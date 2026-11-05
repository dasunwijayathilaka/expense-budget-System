import { Router } from 'express';
import { query } from '../../db/pool';
import { requireAuth } from '../../middleware/auth';

export const dashboardRouter = Router();

dashboardRouter.get('/dashboard', requireAuth, async (req, res) => {
  const isEmployee = req.user!.role === 'employee';
  const userId = req.user!.id;
  const period = new Date().toISOString().slice(0, 7);

  const [statusTotals, budgetUsage, pending, recent] = await Promise.all([
    query<{ status: string; count: number; total: string }>(
      `SELECT status, count(*)::int AS count, COALESCE(sum(amount), 0)::text AS total
         FROM expenses
        WHERE ${isEmployee ? 'submitter_id = $1 AND ' : ''}to_char(expense_date, 'YYYY-MM') = $${isEmployee ? 2 : 1}
        GROUP BY status`,
      isEmployee ? [userId, period] : [period]
    ),
    query(
      `SELECT b.amount::text AS budget, COALESCE(s.spent, 0)::text AS spent,
              (b.amount - COALESCE(s.spent, 0))::text AS remaining,
              CASE WHEN b.amount = 0 THEN 0 ELSE round(COALESCE(s.spent, 0) / b.amount * 100, 1) END AS used_percent,
              c.name AS category_name, b.category_id
         FROM budgets b
         JOIN expense_categories c ON c.id = b.category_id
         LEFT JOIN (
           SELECT e.category_id, sum(e.amount) AS spent
             FROM expenses e
            WHERE e.status IN ('approved','reimbursed') AND to_char(e.expense_date, 'YYYY-MM') = $1
            GROUP BY e.category_id
         ) s ON s.category_id = b.category_id
        WHERE b.period = $1
        ORDER BY used_percent DESC, lower(c.name)`,
      [period]
    ),
    isEmployee
      ? query<{ count: number; total: string }>(
          `SELECT count(*)::int AS count, COALESCE(sum(amount), 0)::text AS total
             FROM expenses WHERE submitter_id = $1 AND status = 'submitted'`,
          [userId]
        )
      : query<{ count: number; total: string }>(
          `SELECT count(*)::int AS count, COALESCE(sum(amount), 0)::text AS total
             FROM expenses WHERE status = 'submitted'`
        ),
    query(
      `SELECT e.id, e.amount::text AS amount, e.status, e.expense_date::text AS expense_date, e.created_at,
              c.name AS category_name, s.display_name AS submitter_name, e.description
         FROM expenses e
         JOIN expense_categories c ON c.id = e.category_id
         JOIN users s ON s.id = e.submitter_id
        WHERE ${isEmployee ? 'e.submitter_id = $1 AND ' : ''}true
        ORDER BY e.created_at DESC
        LIMIT 8`,
      isEmployee ? [userId] : []
    )
  ]);

  const counts: Record<string, { count: number; total: number }> = {};
  let monthTotal = 0;
  for (const row of statusTotals.rows) {
    counts[row.status] = { count: row.count, total: Number(row.total) };
    monthTotal += Number(row.total);
  }

  res.json({
    data: {
      role: req.user!.role,
      period,
      totals: {
        month_total: Number(monthTotal.toFixed(2)),
        submitted: counts.submitted ?? { count: 0, total: 0 },
        approved: counts.approved ?? { count: 0, total: 0 },
        rejected: counts.rejected ?? { count: 0, total: 0 },
        reimbursed: counts.reimbursed ?? { count: 0, total: 0 },
        pending: { count: pending.rows[0].count, total: Number(pending.rows[0].total) }
      },
      budgetUsage: budgetUsage.rows,
      recent: recent.rows
    }
  });
});
