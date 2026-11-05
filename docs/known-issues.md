# Known Issues & Limitations — Expense & Budget Management System

## Fixed during QA (see [bug-reports.md](bug-reports.md) for full detail)

1. **SPA called the API without the `/api` prefix** — the whole browser UI was broken; the
   dashboard crashed on `undefined`. Fixed centrally in `api.ts`, which now also throws
   `invalid_response` on a non-envelope 2xx instead of silently returning `undefined`.
2. **Page scaffolding was unstyled** — five tables lacked the design-system `data` class and 12
   layout classes had no CSS. Fixed; mobile overflow handling added.
3. **Success messages rendered in the error style** — all four pages used `ErrorBanner` for
   success. Fixed to `SuccessBanner`.
4. **Password policy mismatch** — the client demanded 10 characters while the server requires 8.
   Fixed client-side; docs corrected.
5. **Health endpoint reported the wrong service name** (`inventory-management`). Fixed.
6. **Test files failed the production typecheck** (bad callback type; dynamic import under
   `node16` resolution). Fixed; `npm run build` exits 0.

## Limitations (accepted, documented)

### API routes without a UI affordance
The server fully supports and tests `PATCH /api/expenses/:id`, `PATCH /api/categories/:id` and
`PATCH /api/budgets/:id`, but **the SPA does not yet expose edit forms** for them — editing a
submitted expense, renaming a category, or changing a budget amount must go through the API.
The UI offers create and delete only. (All three PATCH routes were exercised directly against
the production build and return correct results.)

### Operational
- **Single-node rate limiting** — the limiter uses in-process memory, so counters reset on
  restart and do not share across instances. The advisory locks that protect budget integrity
  are database-scoped and therefore correct across nodes.
- **UTC date semantics** — "expense date cannot be in the future" compares against UTC today.
  A deployment west of UTC could reject an expense dated "today" locally in the first hours of
  the day. No timezone column or conversion exists.

### Functional (not built)
- **No receipts/attachments** — expenses carry a text note only.
- **Single currency** — amounts are plain numerals formatted as £ in the UI; no currency field,
  exchange rates, or multi-currency support.
- **No notifications** — approvals, rejections and reimbursements produce no email or in-app
  notification; approvers discover work by opening the expenses list.
- **No export** — no CSV/PDF generation for finance hand-off.
- **No undo for reimbursement** — `reimbursed` is terminal; there is no "mark unpaid" path.
  This is deliberate (it is the audit endpoint) but means a mis-click needs a manual DB fix.

### Reporting
- **Month boundaries are UTC calendar months** — the dashboard "this month" window uses the
  UTC month of `expense_date`, not an organisation's fiscal calendar.
- **Budget period granularity is monthly only** — no weekly/quarterly/annual periods.

## Environment note

An intermittent `expenses.test.ts` timeout was observed once and root-caused to a **host-level
I/O stall on this shared VM** (PostgreSQL logged 20.8s/33.6s migrations and a 31.3s checkpoint).
It is not a product defect: the same file passed 3× in isolation and the full suite returned to
37/37 in 22.6s after services were restarted. Evidence in
[test-results.md](test-results.md#one-intermittent-failure--investigated-and-root-caused).
