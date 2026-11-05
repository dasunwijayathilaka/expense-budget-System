import { describe, expect, it } from 'vitest';
import { query } from '../db/pool';
import { createBudget, createCategory, createSession, currentPeriod, req, submitExpense } from './helpers';

describe('concurrent requests', () => {
  it('parallel approvals cannot overspend a budget (advisory lock per category+period)', async () => {
    const manager = await createSession('manager', 'race-mgr');
    const category = await createCategory();
    await createBudget(category.id, 1000);

    // submit three 400 expenses (each fits alone; only two fit together)
    const sessions = await Promise.all(['r1', 'r2', 'r3'].map(async (n) => (await createSession('employee', n)).cookie));
    const submitted = await Promise.all(
      sessions.map((cookie) => submitExpense(cookie, { categoryId: category.id, amount: 400 }))
    );
    for (const s of submitted) expect(s.status).toBe(201);
    const ids = submitted.map((s) => s.body.data.id as string);

    const managers = await Promise.all(['m1', 'm2', 'm3'].map(async (n) => (await createSession('manager', n)).cookie));
    const results = await Promise.all(
      managers.map((cookie, i) => req(cookie).post(`/api/expenses/${ids[i]}/decision`).send({ action: 'approve' }))
    );

    const ok = results.filter((r) => r.status === 200); // decisions return 200 with the updated row
    const conflicts = results.filter((r) => r.status === 409);
    expect(ok).toHaveLength(2); // 400 + 400 = 800 ≤ 1000; the third cannot fit
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].body.error.message).toMatch(/budget exceeded/i);
    expect(conflicts[0].body.error.details).toEqual({ budget: 1000, committed: 800, requested: 400, period: currentPeriod() });

    const spent = await query<{ total: string }>(
      `SELECT COALESCE(sum(amount), 0)::text AS total FROM expenses
        WHERE category_id = $1 AND status IN ('approved','reimbursed')`,
      [category.id]
    );
    expect(Number(spent.rows[0].total)).toBe(800); // never 1200
  }, 30000);

  it('two managers deciding the same expense concurrently: exactly one wins', async () => {
    const category = await createCategory();
    const employee = await createSession('employee', 'dd-emp');
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 60 });
    const managers = await Promise.all(['dda', 'ddb'].map(async (n) => (await createSession('manager', n)).cookie));

    const results = await Promise.all(
      managers.map((cookie) => req(cookie).post(`/api/expenses/${expense.body.data.id}/decision`).send({ action: 'approve' }))
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]); // decision returns 200; the loser gets 409

    const after = await req(managers[0]).get(`/api/expenses/${expense.body.data.id}`);
    expect(after.body.data.status).toBe('approved');
    expect(after.body.data.decided_by).toBeTruthy();

    // the row was decided exactly once
    const decided = await query<{ c: number }>('SELECT count(*)::int AS c FROM expenses WHERE id = $1 AND decided_at IS NOT NULL', [
      expense.body.data.id
    ]);
    expect(decided.rows[0].c).toBe(1);
  }, 30000);

  it('concurrent submissions from the same employee all persist independently', async () => {
    const employee = await createSession('employee', 'subs');
    const category = await createCategory();
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        submitExpense(employee.cookie, { categoryId: category.id, amount: 10 + i, description: `Parallel expense ${i}` })
      )
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    const list = await req(employee.cookie).get('/api/expenses?pageSize=100');
    expect(list.body.meta.total).toBe(5);
  }, 30000);
});
