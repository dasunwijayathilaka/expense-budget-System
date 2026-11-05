import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'period must be YYYY-MM');

const budgetSchema = z.object({
  categoryId: uuid,
  period,
  amount: z.number().min(0).max(999999999)
});

export const budgetsRouter = Router();

/**
 * Budgets with live spend figures for one period (default: current month).
 * Every authenticated role can read budgets (spending transparency).
 */
budgetsRouter.get(
  '/budgets',
  requireAuth,
  validate({ query: z.object({ period: period.optional() }) }),
  async (req, res) => {
    const p = (req.query.period as string | undefined) ?? new Date().toISOString().slice(0, 7);
    const result = await query(
      `SELECT b.id, b.period, b.amount, b.category_id, c.name AS category_name, c.active AS category_active,
              COALESCE(s.spent, 0)::numeric(14,2) AS spent,
              (b.amount - COALESCE(s.spent, 0))::numeric(14,2) AS remaining,
              CASE WHEN b.amount = 0 THEN 0 ELSE round(COALESCE(s.spent, 0) / b.amount * 100, 1) END AS used_percent
         FROM budgets b
         JOIN expense_categories c ON c.id = b.category_id
         LEFT JOIN (
           SELECT e.category_id, sum(e.amount) AS spent
             FROM expenses e
            WHERE e.status IN ('approved','reimbursed')
              AND to_char(e.expense_date, 'YYYY-MM') = $1
            GROUP BY e.category_id
         ) s ON s.category_id = b.category_id
        WHERE b.period = $1
        ORDER BY used_percent DESC, lower(c.name)`,
      [p]
    );
    res.json({ data: result.rows, meta: { period: p, total: result.rows.length } });
  }
);

budgetsRouter.post('/budgets', requireRole('admin'), validate({ body: budgetSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof budgetSchema>;
  try {
    const category = await query('SELECT 1 FROM expense_categories WHERE id = $1', [body.categoryId]);
    if (category.rows.length === 0) throw notFound('Category not found');
    const result = await query(
      `INSERT INTO budgets (category_id, period, amount, created_by) VALUES ($1, $2, $3, $4) RETURNING *`,
      [body.categoryId, body.period, body.amount, req.user!.id]
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw conflict('A budget for that category and period already exists');
    throw error;
  }
});

budgetsRouter.patch(
  '/budgets/:id',
  requireRole('admin'),
  validate({ params: z.object({ id: uuid }), body: budgetSchema.partial().refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as Partial<z.infer<typeof budgetSchema>>;
    const map: Record<string, string> = { categoryId: 'category_id', period: 'period', amount: 'amount' };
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
    try {
      const result = await query(`UPDATE budgets SET ${set.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`, params);
      if (result.rows.length === 0) throw notFound('Budget not found');
      res.json({ data: result.rows[0] });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('A budget for that category and period already exists');
      throw error;
    }
  }
);

budgetsRouter.delete('/budgets/:id', requireRole('admin'), validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query('DELETE FROM budgets WHERE id = $1 RETURNING id', [id]);
  if (result.rows.length === 0) throw notFound('Budget not found');
  res.json({ data: { id, deleted: true } });
});
