# API Reference — Expense & Budget Management System

Base URL: `/api`. Every response uses the `{ data, ... }` envelope; lists add `meta`.
Errors are `{ error: { code, message, details? } }`.

## Conventions

| Aspect | Behaviour |
| --- | --- |
| Content type | `application/json` (requests must send it) |
| CSRF | Every mutation (`POST`/`PATCH`/`DELETE`) must send `X-Requested-With: XMLHttpRequest`; missing → **403** |
| Auth | Session cookie (`httpOnly`, `SameSite=Lax`, `Secure` in production). Unauthenticated → **401** |
| Validation | Zod. Failure → **400** `{ code: "bad_request", message: "Validation failed", details: [{ path, message }] }` |
| IDs | UUIDv4. A malformed id is a **400**, never a 500 or an internals leak |
| Rate limit | Login: **10 attempts / 15 min per (IP + email)**. Other API routes: **600 requests / min per IP**. Exceeding → **429** |
| Unknown route | **404** |

## Roles

| Role | Scope |
| --- | --- |
| `employee` | Own expenses only (hard-scoped server-side), read categories/budgets/dashboard |
| `manager` | Everything an employee can do, plus decide on **others'** expenses and read everyone's list |
| `admin` | Everything, plus categories, budgets, users, and marking expenses reimbursed |

---

## Authentication — `/api/auth`

### `POST /api/auth/login`
Public. Rate-limited to 10 attempts per 15 minutes, keyed by IP **and** submitted email.
```json
{ "email": "admin@budget.local", "password": "••••••••" }
```
**201** → safe user + `Set-Cookie` session. **401** for bad credentials *or* an unknown account
(identical response and timing class, so accounts cannot be enumerated). **429** when throttled.

### `POST /api/auth/logout`
Any authenticated user. Revokes the session row and clears the cookie → **200**.

### `GET /api/auth/me`
Any authenticated user → **200** `{ data: { id, email, displayName, role } }` (no password hash).

### User management — admin only

| Route | Purpose |
| --- | --- |
| `GET /api/auth/users` | List all users (id, email, displayName, role, isActive) |
| `POST /api/auth/users` | Create. Body `{ email, displayName, role, password }` (password ≥ 8 chars). **201** / **409** on duplicate email |
| `PATCH /api/auth/users/:id` | Update `displayName`, `role`, `isActive`, and/or `password`. Deactivating also deletes the user's sessions |

**Self-protection (400):** an admin cannot deactivate their own account or change their own role.
Deactivating another user revokes their sessions immediately.

---

## Expenses — `/api/expenses`

### `GET /api/expenses`
Any authenticated user. Employees are **always** scoped to their own rows — `scope=all` is
ignored for them, so another user's expense is a **404**, not a leak.

Query: `page` (≥1, default 1), `pageSize` (1–100, default 20), `status`, `categoryId` (UUID),
`scope` (`mine`|`all`, default `mine`), `from`/`to` (`YYYY-MM-DD`, applied to `expense_date`).

**200** `{ data: [...], meta: { page, pageSize, total, totalPages } }` — rows are fully joined
with `category_name`, `submitter_name`, `submitter_email`, `decided_by_name`, and `period`.

### `GET /api/expenses/:id`
Owner, or any staff role. Another employee's row → **404** (IDOR defence: no existence leak).

### `POST /api/expenses`
```json
{ "categoryId": "uuid", "amount": 42.5, "expenseDate": "2026-10-13",
  "description": "Client lunch", "note": "optional, ≤500 chars" }
```
**201** with the joined row. Rejections:
- `amount ≤ 0` or `> 1,000,000` → **400** (amounts above that need a purchase order)
- `expenseDate` in the future → **400**
- unknown category → **404**; inactive category → **409**

### `PATCH /api/expenses/:id`
Owner (or admin), **only while `submitted`** — otherwise **409**. Same field validation as create,
including the future-date rule.

### `DELETE /api/expenses/:id`
Owner (or admin), **only while `submitted`** — otherwise **409**. Withdraws (hard-deletes) the row → **200**.

### `POST /api/expenses/:id/decision`
`admin` or `manager`. Body `{ action: "approve" | "reject", note?: "≤300 chars" }` → **200** with the joined row.

Enforced inside one transaction, with `SELECT … FOR UPDATE` on the expense row:
- Deciding your **own** expense → **403** (applies to managers too)
- Not `submitted` → **409**
- **Approve** takes a per-`(category_id, expense_date[YYYY-MM]`) advisory lock, then re-reads
  committed spend (`approved` + `reimbursed`) and compares `committed + amount` to the budget:
  - over budget → **409** `{ budget, committed, requested, period }`
  - **no budget row for that period → approval succeeds unlimited**
- **Reject** records the note and the decision maker.

The lock is what makes **parallel approvals safe**: N concurrent approvals of expenses that
together exceed the budget always leave the committed total ≤ budget (verified with 6 concurrent
approvals against a 1000 budget of 400-unit expenses → exactly 2 succeed, 4×409).

### `POST /api/expenses/:id/reimburse`
`admin` only. Moves `approved → reimbursed` and stamps `paid_at` → **200**.
Not approved → **409**; already reimbursed → **409**; unknown id → **404**.

---

## Categories — `/api/categories`

| Route | Role | Notes |
| --- | --- | --- |
| `GET /api/categories` | any authenticated | Non-admins see active only; admins see all, each with `expense_count` |
| `POST /api/categories` | admin | `{ name (2–80, unique), description (≤500), active }` → **201** / **409** duplicate |
| `PATCH /api/categories/:id` | admin | Partial update of `name`, `description`, `active` |
| `DELETE /api/categories/:id` | admin | **Used categories are deactivated, not deleted** → `{ deleted: false, deactivated: true, expenseCount }`. Unused → hard delete |

Deactivation preserves reporting history and blocks new expenses on that category (**409**).

## Budgets — `/api/budgets`

| Route | Role | Notes |
| --- | --- | --- |
| `GET /api/budgets?period=YYYY-MM` | any authenticated | Live figures: `amount`, `spent`, `remaining`, `used_percent`, `category_name`. Default period = current month |
| `POST /api/budgets` | admin | `{ categoryId, period, amount }` → **201** / **409** duplicate (category, period) |
| `PATCH /api/budgets/:id` | admin | Partial update; an empty patch is **400** "No fields to update" |
| `DELETE /api/budgets/:id` | admin | **200** / **404** for unknown ids |

`spent` counts only `approved` + `reimbursed` expenses dated in that period.

## Dashboard — `/api/dashboard`

`GET /api/dashboard` — any authenticated user. Employees are scoped to their own rows.
```json
{
  "data": {
    "role": "employee", "period": "2026-10",
    "totals": {
      "month_total": 1714.15,
      "submitted": { "count": 2, "total": 522.5 },
      "approved":  { "count": 5, "total": 291.65 },
      "rejected":  { "count": 0, "total": 0 },
      "reimbursed":{ "count": 2, "total": 900 },
      "pending":   { "count": 7, "total": 2167.5 }
    },
    "budgetUsage": [ { "budget": "8000.00", "spent": "5400.00", "remaining": "2600.00",
                       "used_percent": "67.5", "category_name": "Travel", "category_id": "…" } ],
    "recent": [ { "id": "…", "amount": "42.00", "status": "approved", "expense_date": "2026-10-13",
                  "created_at": "…", "category_name": "Meals", "submitter_name": "Eli Employee",
                  "description": "…" } ]
  }
}
```
`totals` covers expenses dated in the current month; `pending` counts everything still `submitted`.

## Health — `/api/health`

`GET /api/health` (public) → `{ data: { status: "ok", service: "expense-budget" } }`.

---

## Status code summary

| Code | Raised by |
| --- | --- |
| 200 | Successful read/update/delete |
| 201 | Successful create (login, expense, category, budget, user) |
| 400 | Validation failure, malformed UUID, future date, self-role change, empty patch |
| 401 | No/expired session, bad credentials |
| 403 | Wrong role, missing CSRF header, own-expense decision |
| 404 | Unknown id, or another employee's expense (no existence leak) |
| 409 | Duplicate email/category/budget, illegal lifecycle transition, over-budget approval, inactive category |
| 429 | Login rate limit exceeded |
