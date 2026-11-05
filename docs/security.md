# Security Notes — Expense & Budget Management System

## Threat model & scope

An internal expense system where money moves: employees submit, managers approve, admins pay.
The assets are **budget integrity** (a budget must never be overspent), **financial privacy**
(one employee must never see or alter another's expenses), and **auditability** (every decision
must name who made it and when).

Adversaries considered: a malicious or curious employee, a manager attempting to self-approve or
to approve beyond budget, a compromised session, forged cross-site requests, SQL injection
through any input, and two approvals racing each other.

## Controls implemented (server-side)

### Authentication
- Passwords hashed with **scrypt** (N=16384, r=8, p=1, 64-byte key) from Node's standard library —
  memory-hard per RFC 7914. No custom cryptography, no bcrypt dependency.
- Session cookie: `httpOnly`, `SameSite=Lax`, `Secure` in production, signed with `SESSION_SECRET`.
- Sessions are rows in `sessions`, so logout and deactivation **revoke** them server-side rather
  than relying on cookie expiry alone.
- Login failures return an **identical 401** for a wrong password and an unknown account, so
  accounts cannot be enumerated.
- **Throttling:** 10 login attempts per 15 minutes keyed by **IP + submitted email** (verified:
  10×401 then 429). General API routes: 600/min per IP.

### Authorization (RBAC)
Roles are `employee`, `manager`, `admin`, enforced by `requireRole` on every mutating route:

| Capability | employee | manager | admin |
| --- | --- | --- | --- |
| Submit/edit/withdraw own expense | ✅ | ✅ | ✅ |
| See everyone's expenses | ❌ (hard-scoped) | ✅ | ✅ |
| Approve / reject | ❌ | ✅ (never own) | ✅ (never own) |
| Mark reimbursed | ❌ | ❌ | ✅ |
| Categories, budgets, users | ❌ | ❌ | ✅ |

An admin **cannot deactivate their own account or change their own role** (400). Deactivating a
user deletes their sessions immediately.

### CSRF & transport
- Every mutation requires the custom header **`X-Requested-With: XMLHttpRequest`**, which
  cross-origin forms cannot set; missing → **403**.
- CORS is restricted to `APP_ORIGIN`; Helmet sets CSP, `X-Content-Type-Options: nosniff`,
  frame options and referrer-policy. `X-Powered-By` is disabled.
- JSON body parsing is capped at **100kb**.

### Input validation & SQL
- Every route validates params, query and body with **Zod**; failures are 400 with field paths,
  never a stack trace.
- All SQL is **parameterised** — no string interpolation of user input anywhere.
- Ids are UUIDs; a malformed id is a 400, not a 500.

### Integrity under concurrency (the core of this app)
- The approve path runs in one transaction that takes `SELECT … FOR UPDATE` on the expense row
  **and** a `pg_advisory_xact_lock` keyed on `(category_id, period)`. Two managers deciding the
  same row → exactly one wins. Parallel approvals of expenses that together exceed the budget
  cannot overspend — verified with 6 concurrent approvals against a 1000 budget: exactly 800
  committed, the rest 409, no 5xx.
- Lifecycle transitions are enforced in SQL (`WHERE status = …`), so edit/withdraw/decide/
  reimburse in an illegal state return 409 rather than corrupting history.
- Categories with history are **deactivated, not deleted**, so financial reporting survives.

### Privacy
- Employees are scoped by `submitter_id` **in the query itself**, not by a client-side filter;
  a foreign expense id returns **404** (no existence leak).
- API responses never include `password_hash`; the user-list screen was checked in the browser
  DOM for hash leakage.

## Dependency & secret hygiene
- `npm audit --audit-level=low` → **0 vulnerabilities**.
- Secret scan with **gitleaks 8.30.1** over exactly the committable payload
  (`git ls-files --cached --others --exclude-standard`, 71 files for this project) → **0 findings**.
  The scanner was validated against a canary file and against `.env`, so a clean result reflects
  real absence, not a broken tool.
- `.env` is gitignored and `.env.example` holds **placeholders only**; `.pgcreds/`, `.pgdata/`
  and `node_modules/` are excluded. No credential, token, key or certificate is committed.

## Verified security tests
`security.test.ts` (10) + `auth.test.ts` (8) cover the RBAC matrix, self-approval ban,
self-protection, CSRF header enforcement, identical 401s, throttling, cookie flags, security
headers, malformed-id handling, inactive-category blocking, and used-category deactivation.

## Known residual risks
- **Rate-limit state is per process** — a restart resets counters; a multi-node deployment would
  need a shared store.
- **No 2FA / MFA** and no password complexity rules beyond length.
- **No audit log table** — decision actor and timestamp live on the expense row itself; there is
  no separate append-only trail of every read or state change.
- **No encryption at rest** beyond PostgreSQL defaults; no field-level encryption for amounts.
- **UTC-only date validation** (see [known-issues.md](known-issues.md)).
