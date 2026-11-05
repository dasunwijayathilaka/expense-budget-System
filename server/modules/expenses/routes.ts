import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');

const createSchema = z.object({
  categoryId: uuid,
  amount: z.number().positive().max(1000000, 'Amounts above 1,000,000 need a purchase order'),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expenseDate must be YYYY-MM-DD'),
  description: z.string().trim().min(3).max(300),
  note: z.string().trim().max(500).default('')
});

const updateSchema = createSchema.partial().refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['submitted', 'approved', 'rejected', 'reimbursed']).optional(),
  categoryId: uuid.optional(),
  scope: z.enum(['mine', 'all']).default('mine'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

const decisionSchema = z.object({
  action: z.enum(['approve', 'reject']),
  note: z.string().trim().max(300).default('')
});

const SELECT_EXPENSE = `
  SELECT e.id, e.submitter_id, e.category_id, e.amount::text AS amount, e.expense_date::text AS expense_date,
         e.description, e.note, e.status, e.decided_by, e.decided_at, e.decision_note, e.paid_at,
         e.created_at, e.updated_at,
         c.name AS category_name,
         s.display_name AS submitter_name, s.email AS submitter_email,
         d.display_name AS decided_by_name,
         to_char(e.expense_date, 'YYYY-MM') AS period
    FROM expenses e
    JOIN expense_categories c ON c.id = e.category_id
    JOIN users s ON s.id = e.submitter_id
    LEFT JOIN users d ON d.id = e.decided_by`;

export const expensesRouter = Router();

/** Expense list — employees default to their own, managers to everyone. */
expensesRouter.get('/expenses', requireAuth, validate({ query: listQuery }), async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listQuery>;
  const staff = req.user!.role !== 'employee';
  const mine = !staff || q.scope !== 'all';

  const clauses: string[] = [];
  const params: unknown[] = [];
  if (mine) {
    params.push(req.user!.id);
    clauses.push(`e.submitter_id = $${params.length}`);
  }
  if (q.status) {
    params.push(q.status);
    clauses.push(`e.status = $${params.length}`);
  }
  if (q.categoryId) {
    params.push(q.categoryId);
    clauses.push(`e.category_id = $${params.length}`);
  }
  if (q.from) {
    params.push(q.from);
    clauses.push(`e.expense_date >= $${params.length}`);
  }
  if (q.to) {
    params.push(q.to);
    clauses.push(`e.expense_date <= $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const total = await query<{ count: number }>(`SELECT count(*)::int AS count FROM expenses e ${where}`, params);
  params.push(q.pageSize, (q.page - 1) * q.pageSize);
  const rows = await query(
    `${SELECT_EXPENSE} ${where}
      ORDER BY e.expense_date DESC, e.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  res.json({
    data: rows.rows,
    meta: { page: q.page, pageSize: q.pageSize, total: total.rows[0].count, totalPages: Math.max(1, Math.ceil(total.rows[0].count / q.pageSize)) }
  });
});

expensesRouter.get('/expenses/:id', requireAuth, validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query(`${SELECT_EXPENSE} WHERE e.id = $1`, [id]);
  if (result.rows.length === 0) throw notFound('Expense not found');
  const row = result.rows[0];
  const staff = req.user!.role !== 'employee';
  if (!staff && row.submitter_id !== req.user!.id) throw notFound('Expense not found');
  res.json({ data: row });
});

/** Submit an expense (employees for themselves; managers/admin may submit too). */
expensesRouter.post('/expenses', requireAuth, validate({ body: createSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof createSchema>;
  const today = new Date().toISOString().slice(0, 10);
  if (body.expenseDate > today) throw badRequest('Expense date cannot be in the future');

  const created = await withTransaction(async (t) => {
    const category = await t.query<{ active: boolean }>('SELECT active FROM expense_categories WHERE id = $1', [body.categoryId]);
    if (category.rows.length === 0) throw notFound('Category not found');
    if (!category.rows[0].active) throw conflict('That category is inactive');
    const inserted = await t.query(
      `INSERT INTO expenses (submitter_id, category_id, amount, expense_date, description, note)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [req.user!.id, body.categoryId, body.amount, body.expenseDate, body.description, body.note]
    );
    return inserted.rows[0] as { id: string };
  });

  const row = await query(`${SELECT_EXPENSE} WHERE e.id = $1`, [created.id]);
  res.status(201).json({ data: row.rows[0] });
});

/** Edit your own expense while it is still `submitted`. */
expensesRouter.patch(
  '/expenses/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }), body: updateSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as Partial<z.infer<typeof createSchema>> & { expenseDate?: string };
    if (body.expenseDate && body.expenseDate > new Date().toISOString().slice(0, 10)) {
      throw badRequest('Expense date cannot be in the future');
    }

    const updated = await withTransaction(async (t) => {
      const found = await t.query<{ submitter_id: string; status: string; category_id: string }>(
        'SELECT submitter_id, status, category_id FROM expenses WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (found.rows.length === 0) throw notFound('Expense not found');
      const expense = found.rows[0];
      const isAdmin = req.user!.role === 'admin';
      if (expense.submitter_id !== req.user!.id && !isAdmin) throw notFound('Expense not found');
      if (expense.status !== 'submitted') throw conflict(`Only submitted expenses can be edited (this one is ${expense.status})`);
      if (expense.submitter_id !== req.user!.id && !isAdmin) throw forbidden();

      if (body.categoryId) {
        const category = await t.query<{ active: boolean }>('SELECT active FROM expense_categories WHERE id = $1', [body.categoryId]);
        if (category.rows.length === 0) throw notFound('Category not found');
        if (!category.rows[0].active) throw conflict('That category is inactive');
      }

      const map: Record<string, string> = {
        categoryId: 'category_id',
        amount: 'amount',
        expenseDate: 'expense_date',
        description: 'description',
        note: 'note'
      };
      const set: string[] = [];
      const params: unknown[] = [];
      for (const [key, column] of Object.entries(map)) {
        const value = (body as Record<string, unknown>)[key];
        if (value !== undefined) {
          params.push(value);
          set.push(`${column} = $${params.length}`);
        }
      }
      if (set.length === 0) throw badRequest('No fields to update');
      params.push(id);
      const result = await t.query(`UPDATE expenses SET ${set.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING id`, params);
      return result.rows[0];
    });

    const row = await query(`${SELECT_EXPENSE} WHERE e.id = $1`, [updated.id]);
    res.json({ data: row.rows[0] });
  }
);

/** Withdraw your own submitted expense (or any, for admins). */
expensesRouter.delete(
  '/expenses/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const found = await query<{ submitter_id: string; status: string }>('SELECT submitter_id, status FROM expenses WHERE id = $1', [id]);
    if (found.rows.length === 0) throw notFound('Expense not found');
    const isAdmin = req.user!.role === 'admin';
    if (found.rows[0].submitter_id !== req.user!.id && !isAdmin) throw notFound('Expense not found');
    if (found.rows[0].status !== 'submitted') {
      throw conflict(`Only submitted expenses can be withdrawn (this one is ${found.rows[0].status})`);
    }
    await query('DELETE FROM expenses WHERE id = $1', [id]);
    res.json({ data: { id, deleted: true } });
  }
);

/**
 * Approve or reject. Enforces: staff-only, never your own expense, and — inside
 * a transaction with a per-(category, period) advisory lock — that approved spend
 * stays within the budget when one exists. Parallel approvals cannot overspend.
 */
expensesRouter.post(
  '/expenses/:id/decision',
  requireRole('admin', 'manager'),
  validate({ params: z.object({ id: uuid }), body: decisionSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof decisionSchema>;

    const outcome = await withTransaction(async (t) => {
      const found = await t.query<{
        id: string;
        submitter_id: string;
        category_id: string;
        amount: string;
        expense_date: string;
        status: string;
      }>(
        'SELECT id, submitter_id, category_id, amount::text AS amount, expense_date::text AS expense_date, status FROM expenses WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (found.rows.length === 0) throw notFound('Expense not found');
      const expense = found.rows[0];
      if (expense.submitter_id === req.user!.id) throw forbidden('You cannot decide on your own expense');
      if (expense.status !== 'submitted') throw conflict(`Only submitted expenses can be decided (this one is ${expense.status})`);

      if (body.action === 'approve') {
        const period = expense.expense_date.slice(0, 7);
        // serialise approvals per (category, period) so parallel approvals cannot overspend
        await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${expense.category_id}|${period}`]);

        const budget = await t.query<{ amount: string }>(
          'SELECT amount::text AS amount FROM budgets WHERE category_id = $1 AND period = $2',
          [expense.category_id, period]
        );
        if (budget.rows.length > 0) {
          const spent = await t.query<{ total: string }>(
            `SELECT COALESCE(sum(amount), 0)::text AS total FROM expenses
              WHERE category_id = $1 AND status IN ('approved','reimbursed')
                AND to_char(expense_date, 'YYYY-MM') = $2`,
            [expense.category_id, period]
          );
          const budgetAmount = Number(budget.rows[0].amount);
          const committed = Number(spent.rows[0].total);
          const requested = Number(expense.amount);
          if (committed + requested > budgetAmount + 1e-9) {
            throw conflict('Budget exceeded for this category and period', {
              budget: budgetAmount,
              committed: Number(committed.toFixed(2)),
              requested,
              period
            });
          }
        }

        const updated = await t.query(
          `UPDATE expenses SET status = 'approved', decided_by = $1, decided_at = now(), decision_note = $2, updated_at = now()
            WHERE id = $3 RETURNING id`,
          [req.user!.id, body.note, id]
        );
        return updated.rows[0];
      }

      const updated = await t.query(
        `UPDATE expenses SET status = 'rejected', decided_by = $1, decided_at = now(), decision_note = $2, updated_at = now()
          WHERE id = $3 RETURNING id`,
        [req.user!.id, body.note, id]
      );
      return updated.rows[0];
    });

    const row = await query(`${SELECT_EXPENSE} WHERE e.id = $1`, [outcome.id]);
    res.json({ data: row.rows[0] });
  }
);

/** Admin: mark an approved expense as reimbursed (paid out). */
expensesRouter.post(
  '/expenses/:id/reimburse',
  requireRole('admin'),
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const updated = await query(
      `UPDATE expenses SET status = 'reimbursed', paid_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'approved' RETURNING id`,
      [id]
    );
    if (updated.rows.length === 0) {
      const exists = await query('SELECT status FROM expenses WHERE id = $1', [id]);
      if (exists.rows.length === 0) throw notFound('Expense not found');
      throw conflict(`Only approved expenses can be reimbursed (this one is ${exists.rows[0].status})`);
    }
    const row = await query(`${SELECT_EXPENSE} WHERE e.id = $1`, [id]);
    res.json({ data: row.rows[0] });
  }
);
