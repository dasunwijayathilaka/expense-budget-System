# Test Plan — Expense & Budget Management System

## 1. Objective

Prove that expenses cannot be double-decided, cannot overspend a budget (including under
concurrency), and cannot be read or acted on across role or ownership boundaries — and that
the production build serves a working, responsive UI for every role.

## 2. Scope

**In scope**
- Server-side business rules: lifecycle, budget enforcement, RBAC, IDOR, validation
- Concurrency: parallel approvals against one budget; parallel decisions on one row
- Production build: typecheck, server compile, client bundle, static SPA serving, security headers
- Browser E2E through the real UI for all three roles, plus a mobile viewport
- Dependency audit and secret scan of the committable payload

**Out of scope (documented as limitations)**
- Email/notification delivery, receipt uploads, multi-currency, CSV/PDF export
- Multi-node rate-limit state (see known-issues.md)
- Load/stress testing beyond the targeted concurrency probes

## 3. Test levels

| Level | Tool | Count | Target |
| --- | --- | --- | --- |
| Integration (API + DB) | Vitest + Supertest | 37 | Every route and invariant, against a real PostgreSQL test database |
| Browser E2E | Playwright (Chromium) | 31 | Full workflows per role, modal validation, responsive behaviour |
| API smoke | scripted HTTP | 60+ | Business-rule spot checks against the production build |

Integration tests run against `TEST_DATABASE_URL` — a **separate database** from the
application, so no test can damage real data.

## 4. Environments

| Environment | Purpose |
| --- | --- |
| PostgreSQL 16 (local cluster, port 55432) | `exp05_budget` (app), `exp05_budget_test` (tests) |
| `npm run build && NODE_ENV=production npm start` | Production-verified runtime on port 3005 |
| Chromium 156 via Playwright | Headless E2E + screenshots (1440×900 and 390×844) |

## 5. Test data strategy

- Tests create their own fixtures per case (unique categories/emails via UUID suffixes) and are
  safe to re-run.
- The browser E2E marks every row it creates with `E2E <epoch>` in the description, withdraws
  what it can through the UI, and cleans its own residue — so it is repeatable and never
  touches another user's rows.
- Concurrency tests use deliberately oversized requests against a small budget so the invariant
  (committed ≤ budget) is checked with real numbers.

## 6. Entry criteria

- Migrations applied to both databases
- `npm ci` clean; typecheck passing
- Production server running and `/api/health` returning `ok`

## 7. Exit criteria

- 37/37 integration tests pass across 3 consecutive runs (no flakes)
- 31/31 browser checks pass, repeatable on an immediate second run, with zero console errors,
  zero page errors, and no unexpected HTTP ≥400 responses
- Build exit 0; production runtime serves the SPA and API
- `npm audit` clean; secret scan of the payload clean
- Every defect found is fixed, re-verified, and recorded in bug-reports.md

## 8. Risk-based focus areas

1. **Budget integrity under concurrency** — the advisory lock is the single most important
   control; tested with 6 parallel approvals.
2. **Cross-user data access (IDOR)** — every read/write route is probed with a second employee's
   session; expected result is always 404/403, never 200.
3. **Lifecycle tampering** — edit/withdraw/decide/reimburse are each attempted in every illegal
   state and must return 409.
4. **Client/server contract drift** — the SPA must call the real API paths; regression-tested by
   the E2E login→dashboard flow (see BUG-001).

## 9. Defect management

Defects are logged in [bug-reports.md](bug-reports.md) with severity, root cause, fix and the
test that proves the fix. Known-but-accepted items live in [known-issues.md](known-issues.md).
