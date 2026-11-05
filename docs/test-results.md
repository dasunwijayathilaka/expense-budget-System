# Test Results — Expense & Budget Management System

All results below are from actual executions on **2026-10-13** against the production build
and the real PostgreSQL test database.

## Summary

| Level | Tool | Passed | Failed | Not run |
| --- | --- | --- | --- | --- |
| Integration (API + DB) | Vitest + Supertest | **37** | 0 | 0 |
| Browser E2E | Playwright (Chromium 156) | **31** | 0 | 0 |
| API smoke (business rules) | scripted HTTP | **60+** | 0 | 0 |
| Typecheck | `tsc` (server + client) | **0 errors** | — | — |
| Production build | `npm run build` | **exit 0** | — | — |

## Integration test results

```
 Test Files  6 passed (6)
      Tests  37 passed (37)
   Duration  22.62s
```

| File | Tests | Result | Notes |
| --- | --- | --- | --- |
| `auth.test.ts` | 8 | ✅ pass | Sessions, CSRF, throttling, cookie flags |
| `security.test.ts` | 10 | ✅ pass | RBAC matrix, self-protection, headers |
| `expenses.test.ts` | 7 | ✅ pass | Lifecycle, IDOR scoping, filters |
| `budgets.test.ts` | 6 | ✅ pass | CRUD, spend calculation, enforcement |
| `concurrency.test.ts` | 3 | ✅ pass | Advisory-lock proofs |
| `dashboard.test.ts` | 3 | ✅ pass | Aggregation and scoping |

**Stability:** 6 consecutive green runs in this session (37/37 each). Suite duration returned to
its ~22s baseline once the VM's I/O stall cleared.

### One intermittent failure — investigated and root-caused

During an earlier block of runs the suite degraded run-over-run (105s → 139s → 193s) and one
test failed:

```
FAIL server/tests/expenses.test.ts > expense management >
     scopes lists to the employee and hides other people's expenses (IDOR 404)
Error: Test timed out in 20000ms
```

**This was environmental, not a product defect.** Evidence gathered:
- The failure was a **timeout**, not an assertion failure — the IDOR assertions never ran.
- PostgreSQL's own log recorded the cause: migrations applied by the test setup took
  **20,803 ms** and **33,592 ms**, and a single checkpoint took **31,294 ms**
  (`checkpoint complete: … write=21.477 s, sync=1.670 s`). This shared VM was experiencing
  severe I/O stalls.
- Query latency measured after recovery: **33–44 ms** for `SELECT 1`; scrypt hashing (the other
  CPU cost in session setup) measured **48–54 ms** per hash. Neither can approach 20s.
- Same file run in isolation 3× → **7/7 passed** every time.
- After the stall cleared and services were restarted → **37/37, 22.62s**, then 3 more green runs.

The test dropped/recreates its schema per run by design (`global-setup.ts`), so it is always
correct; it is simply sensitive to host-level I/O stalls. It does not indicate a logic defect.

## Browser E2E results

```
E2E: 31/31 checks passed
consoleErrors: []   pageErrors: []   failedRequests: []
```

| Role / viewport | Checks | Result |
| --- | --- | --- |
| Employee (1440×900) | 10 | ✅ all pass |
| Manager (1440×900) | 8 | ✅ all pass |
| Admin (1440×900) | 7 | ✅ all pass |
| Mobile (390×844) | 5 | ✅ all pass |
| Cross-cutting | 1 | ✅ pass (no console/page errors, no unexpected HTTP failures) |

**Repeatability:** an immediate second run also returned **31/31, exit 0**. The script marks
everything it creates with `E2E <epoch>`, withdraws what it can through the UI, and cleans its
own residue, so it never collides with itself or another user's data.

## Production runtime verification

| Check | Result |
| --- | --- |
| `GET /api/health` | `{"data":{"status":"ok","service":"expense-budget"}}` |
| `GET /` | **200** `text/html` (SPA shell) |
| JS asset | **200** `application/javascript` (296.76 kB) |
| CSS asset | **200** `text/css` (11.75 kB) |
| Security headers | CSP, `X-Content-Type-Options: nosniff`, frame options, referrer-policy present |
| `X-Powered-By` | Absent |

## Business-rule smoke results

Verified against the running production server with real sessions:

| Rule | Result |
| --- | --- |
| Lifecycle `submitted → approved → reimbursed` | ✅ |
| Edit/withdraw after decision | ✅ 409 |
| Re-decide an already-decided row | ✅ 409 |
| Reimburse a non-approved row | ✅ 409 |
| Double reimbursement | ✅ 409 |
| Self-approval (manager's own expense) | ✅ 403 |
| Employee decides / reimburses | ✅ 403 |
| Manager reimburses | ✅ 403 |
| Another employee reads a foreign row (IDOR) | ✅ 404 |
| Future-dated expense | ✅ 400 |
| Over-budget approval | ✅ 409 with `{budget, committed, requested, period}` |
| Exactly-at-budget approval | ✅ 200 |
| **6 parallel approvals vs a 1000 budget of 400-unit rows** | ✅ mixed 200/409, **exactly 800 committed**, none 5xx |
| Duplicate category / budget | ✅ 409 |
| Manager cannot create budgets | ✅ 403 |
| Login throttling | ✅ 10×401 then **429**, keyed per (IP + email) |
| Password-hash leakage in the user list | ✅ absent from the DOM and the API |

## Security checks

| Check | Result |
| --- | --- |
| `npm audit --audit-level=low` | ✅ **0 vulnerabilities** |
| Secret scan (gitleaks 8.30.1) | ✅ **0 findings** across all **71** committable P5 files |
| Scanner self-test | ✅ Canary file detected; `.env` (gitignored, outside payload) → 1 finding, confirming the scanner works and the exclusion is what keeps the payload clean |
| Payload hygiene | ✅ No `.env`, `.pgcreds`, `.pgdata`, key or cert files in the committable payload; `node_modules/` and `dist/` excluded |

## Artifacts

- 13 screenshots under `docs/screenshots/` — `employee/` (dashboard, expense-created, validation-error),
  `manager/` (decided, budgets), `admin/` (reimbursed, budgets, categories, users),
  `mobile/` (dashboard, nav-open, expenses)
- Full E2E JSON report printed by `scripts/e2e-ui.mjs` (per-check pass/fail + browser error arrays)
