# Bug Reports — Expense & Budget Management System

Defects found during implementation and QA (automated tests, code review, browser E2E) and
their resolution. Every defect listed here is **fixed and re-verified**.

---

## BUG-001 — SPA called the API without the `/api` prefix; the whole UI was broken
- **Severity:** Critical (the application did not work at all in a browser)
- **Detected by:** first browser E2E run — the page crashed with
  `TypeError: Cannot read properties of undefined (reading 'totals')` and never rendered an `<h1>`
- **Root cause:** resource calls were written as `api.get('/expenses')`, `api.get('/dashboard')`,
  `api.get('/categories')`, `api.get('/budgets')`, `api.post('/auth/users')`, … but `api.ts`
  passed those paths straight to `fetch()`. Express has no such routes, so the SPA fallback
  answered **200 with `index.html`**. `api.ts` then failed to `JSON.parse` the HTML, silently set
  the payload to `null`, and returned `undefined` as `data` — which the dashboard dereferenced.
  Server-side integration tests never caught it because they call `/api/…` directly.
- **Fix:** centralised prefixing in `api.ts` (`apiUrl()` adds `/api` unless already present), and
  `request()` now **throws** `invalid_response` when a 2xx response is not the expected
  `{ data }` envelope, so a mis-routed call can never again hand `undefined` to a page.
  `HomePage` also renders an error banner instead of dereferencing a missing payload.
- **Verified by:** browser E2E login → dashboard flow (31/31, twice); 37/37 integration tests;
  production build.

## BUG-002 — Page scaffolding was unstyled: tables had no design-system class and 12 layout
classes had no CSS
- **Severity:** High (layout broken across every page)
- **Detected by:** audit comparing every `className` used in `pages/` against `styles.css`
- **Root cause:** the design system styles tables as `table.data`, but all five pages rendered a
  bare `<table>` — so header, cell padding, hover and sticky-header rules never applied. Twelve
  classes used by the pages (`page`, `page-header`, `card-header`, `filters-bar`, `field-label`,
  `form-row`, `num`, `table-actions`, `detail-grid`, `detail-item`, `detail-label`, `budget-row`)
  had no matching CSS at all.
- **Fix:** added `className="data"` to all five tables and appended the missing rules, including
  a `max-width: 820px` block that stacks form rows and detail grids and lets the content column
  scroll the table horizontally on mobile.
- **Verified by:** rebuild, then browser E2E screenshots at 1440×900 and 390×844, plus the
  "no horizontal overflow" mobile checks.

## BUG-003 — Success confirmations were rendered in the error banner style
- **Severity:** Medium (misleading feedback on every successful action)
- **Detected by:** screenshot review after the E2E run
- **Root cause:** `ExpensesPage`, `BudgetsPage`, `CategoriesPage` and `UsersPage` rendered their
  success message through `ErrorBanner`, which applies the red `alert-error` treatment — so
  "Expense submitted for approval." appeared as a red error.
- **Fix:** added the expense/category/budget statuses to `statusBadge`'s colour map and switched
  all four pages to the existing `SuccessBanner` (green, `role="status"`).
- **Verified by:** E2E waits on `.alert-success` for submit, approve, reimburse, category
  create/delete; screenshots show green confirmations.

## BUG-004 — `api.ts` returned `undefined` instead of failing on a bad response shape
- **Severity:** High (converted BUG-001 from a clear error into a crash)
- **Detected by:** root-cause analysis of BUG-001
- **Root cause:** on a 2xx response whose body was not valid JSON, `request()` set the payload to
  `null` and returned `{ data: undefined }` without any error.
- **Fix:** `request()` now throws `ApiError(..., 'invalid_response')` when the body is non-empty
  but not JSON, or when the `{ data }` envelope is missing.
- **Verified by:** typecheck and full test suite after the change.

## BUG-005 — Password policy mismatch: client required 10 characters, server only 8
- **Severity:** Low (inconsistent UX; a valid 8–9 character password was blocked in the UI)
- **Detected by:** cross-checking the client form constraints against `createUserSchema`
- **Root cause:** `UsersPage` set `minLength={10}` with the hint "At least 10 characters" while the
  server's Zod schema enforces `min(8)`.
- **Fix:** client now matches the server (`minLength={8}`, hint updated). The API docs were
  corrected to state the real minimum.
- **Verified by:** rebuild; E2E still passes; `docs/api.md` states ≥ 8.

## BUG-006 — Health endpoint reported the wrong service name
- **Severity:** Low (misleading operational signal)
- **Detected by:** runtime verification against the production build
- **Root cause:** `GET /api/health` returned `service: 'inventory-management'`, a leftover value
  copied from the project-3 scaffold.
- **Fix:** corrected to `service: 'expense-budget'`.
- **Verified by:** `curl /api/health` on the production server.

## BUG-007 — Test files failed the production typecheck
- **Severity:** Medium (blocked `npm run build`)
- **Detected by:** running `npm run build`, which typechecks the server project including tests
- **Root cause:** (a) `budgets.test.ts` declared its row callback as
  `(b: { category_id: string })` but then read `b.amount`; (b) `dashboard.test.ts` used a dynamic
  `await import('./helpers')`, which is invalid under the project's `node16` module resolution
  and needs an explicit `.js` extension.
- **Fix:** typed the callback with `amount: string`, and replaced the dynamic import with the
  statically imported `req` already present in that file.
- **Verified by:** `npm run build` exit 0.

## BUG-008 — Seed migration broken by heredoc backslash doubling
- **Severity:** Medium (schema/email validation silently wrong after seeding)
- **Detected by:** reviewing the generated migration before applying it
- **Root cause:** writing the migration through a shell heredoc turned the SQL email regex `\.` into
  `\\.` — a literal backslash followed by any character — so the constraint did not do what it
  claimed. The database was still empty, so no data needed repair.
- **Fix:** rewrote the migration file so the regex survives literally, and re-applied it.
- **Verified by:** migrations applied cleanly; validation tests pass.

---

## Test-side defects (script bugs, not product bugs)

These were false alarms raised by the E2E harness; the product behaved correctly in each case.

1. **Validation step omitted the category selection**, so the server rejected the payload with
   "Validation failed" before it could evaluate the future date. The assertion expected a date
   message and failed. Fixed by selecting a category first — the assertion then correctly matched
   "Expense date cannot be in the future".
2. **Category-delete check waited on `.alert-success`**, which was still on screen from the
   preceding create action, so the check ran before the row disappeared. Fixed by waiting for the
   row itself to vanish.
3. **First smoke script expected login → 200**, but the API intentionally returns **201** (asserted
   in `auth.test.ts`). Corrected the expectation; four "failures" disappeared.
4. **First smoke script expected a manager's `reimburse` call to return 409**, but RBAC runs first
   and correctly returns **403**. Corrected the expectation.
5. **Budget-math arithmetic in the first smoke script was wrong** (400 + 650 > 1000 fits a 1000
   budget), producing two cascade "failures". The corrected follow-up run went **17/17**.

## Non-defects investigated

- **Intermittent `expenses.test.ts` timeout** — a 20s timeout (not an assertion failure) during a
  period when PostgreSQL logged 20.8s and 33.6s migrations and a 31.3s checkpoint. Root cause was a
  host-level I/O stall on this shared VM; the same file passed 3× in isolation and the suite
  returned to 37/37 in 22.6s afterwards. Full evidence in
  [test-results.md](test-results.md#one-intermittent-failure--investigated-and-root-caused).
