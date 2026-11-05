# Test Cases — Expense & Budget Management System

37 automated integration cases (`server/tests/`) plus 31 browser checks (`scripts/e2e-ui.mjs`).

## Authentication — `auth.test.ts` (8)

| # | Case | Requirement covered | Expected |
| --- | --- | --- | --- |
| A1 | Login with valid credentials | Session establishment | **201**, `httpOnly` session cookie set |
| A2 | Bad password vs unknown account | No account enumeration | Identical **401** for both |
| A3 | Malformed login payload | Input validation | **400** with field details |
| A4 | Logout revokes the session | Session lifecycle | Reuse of the cookie afterwards → **401** |
| A5 | Expired session | Session lifecycle | Treated as unauthenticated → **401** |
| A6 | Mutation without CSRF header | CSRF protection | **403** |
| A7 | Protected route without session | Auth gate | **401** |
| A8 | Session cookie flags | Transport hardening | `httpOnly`, `SameSite=Lax`, no hash in `/me` |

## Expense management — `expenses.test.ts` (7)

| # | Case | Requirement covered | Expected |
| --- | --- | --- | --- |
| E1 | Submit an expense | Create path | **201**, row fully joined (category, submitter) |
| E2 | Validate amount, date, description, category | Input rules | **400**/**404** per field; future date **400** |
| E3 | Employee list scoping | IDOR defence | Own rows only; another user's id → **404** |
| E4 | Edit and withdraw while submitted | Lifecycle | **200** while submitted; decided rows → **409** |
| E5 | Full decision lifecycle | Lifecycle | approve → reimburse → row locked (**409** on further edits) |
| E6 | Reject with a decision note | Decision audit | Note and decision maker stored; re-decision → **409** |
| E7 | Filters and pagination | Query surface | status/category/date-range/page filters all honoured |

## Budgets — `budgets.test.ts` (6)

| # | Case | Requirement covered | Expected |
| --- | --- | --- | --- |
| B1 | Create, read and update budgets | CRUD | **201**/**200**; duplicate (category, period) → **409** |
| B2 | `spent` counts only approved + reimbursed | Calculation | Submitted/rejected amounts excluded |
| B3 | Approval enforces the budget with precise details | Budget rule | Over-budget approve → **409** with `{budget, committed, requested, period}` |
| B4 | A category without a budget is never blocked | Budget rule | Approval succeeds unlimited |
| B5 | Delete budgets (admin only) | RBAC | **200**; unknown id → **404** |
| B6 | Period filtering | Query surface | Only the requested period returned |

## Concurrency — `concurrency.test.ts` (3)

| # | Case | Requirement covered | Expected |
| --- | --- | --- | --- |
| C1 | Parallel approvals cannot overspend | Budget integrity | Advisory lock; committed total ≤ budget |
| C2 | Two managers decide the same row concurrently | Single-decision guarantee | Exactly one wins, the other **409** |
| C3 | Concurrent submissions by one employee | Write isolation | All persist independently |

## Dashboard — `dashboard.test.ts` (3)

| # | Case | Requirement covered | Expected |
| --- | --- | --- | --- |
| D1 | Aggregate the month by status with budget usage | Calculation | Counts and totals match the database |
| D2 | Scope the dashboard to the signed-in employee | IDOR defence | Employee sees only their own figures |
| D3 | Require authentication | Auth gate | Unauthenticated → **401** |

## Security & RBAC — `security.test.ts` (10)

| # | Case | Requirement covered | Expected |
| --- | --- |--- | --- |
| S1 | Every role may read categories, budgets, dashboard | Read transparency | **200** for employee, manager, admin |
| S2 | Only admin manages categories and budgets | RBAC | Employee/manager → **403** |
| S3 | Employees cannot decide or reimburse | RBAC | **403** |
| S4 | Managers cannot reimburse | Separation of duties | **403** |
| S5 | A manager never decides on their own expense | Self-approval ban | **403** |
| S6 | Malformed ids return validation errors | Input safety | **400**, no internals leaked |
| S7 | Strict security headers | Transport hardening | CSP and friends present |
| S8 | Admin cannot deactivate or re-role their own account | Privilege safety | **400** |
| S9 | Inactive categories cannot receive new expenses | Data rule | **409** |
| S10 | Deleting a used category deactivates it | History preservation | `{ deactivated: true, expenseCount }` |

## Browser E2E — `scripts/e2e-ui.mjs` (31 checks)

| Group | Checks |
| --- | --- |
| Employee | UI login; nav hides Users; dashboard stats render; submit via modal; row appears as submitted; no Decide action on own expense; future-date rejection surfaced in the modal; status filter correctness; `/users` renders not-found (no table); withdraw removes the row |
| Manager | UI login; nav hides Users; defaults to "everyone"; sees the employee's expense; approve via modal; status → approved; no "Mark paid" action; budgets readable; no "New budget" button |
| Admin | Nav includes Users; reimburse → reimbursed; budgets table with usage bars; create + delete a category; list users; **no password hashes in the DOM** |
| Mobile (390×844) | Hamburger visible; sidebar starts off-canvas; nav toggles; no horizontal overflow on dashboard or expenses |
| Cross-cutting | Zero console errors, zero page errors, no unexpected HTTP ≥400 |
