import { describe, expect, it } from 'vitest';
import { createBudget, createCategory, createSession, currentPeriod, req, submitExpense } from './helpers';

describe('budgets', () => {
  it('creates, reads and updates budgets; duplicates are rejected', async () => {
    const admin = await createSession('admin', 'bud');
    const category = await createCategory();

    const created = await req(admin.cookie).post('/api/budgets').send({ categoryId: category.id, period: '2099-01', amount: 1000 });
    expect(created.status).toBe(201);

    const duplicate = await req(admin.cookie).post('/api/budgets').send({ categoryId: category.id, period: '2099-01', amount: 5 });
    expect(duplicate.status).toBe(409);

    const patched = await req(admin.cookie).patch(`/api/budgets/${created.body.data.id}`).send({ amount: 2000 });
    expect(patched.status).toBe(200);
    expect(Number(patched.body.data.amount)).toBe(2000);

    const invalidPeriod = await req(admin.cookie).post('/api/budgets').send({ categoryId: category.id, period: '2099-13', amount: 5 });
    expect(invalidPeriod.status).toBe(400);

    const unknownCategory = await req(admin.cookie).post('/api/budgets').send({ categoryId: '00000000-0000-4000-8000-000000000000', period: '2099-02', amount: 5 });
    expect(unknownCategory.status).toBe(404);
  });

  it('computes spent / remaining / used_percent from approved and reimbursed expenses only', async () => {
    const admin = await createSession('admin', 'bud-calc');
    const manager = await createSession('manager', 'bud-calc-mgr');
    const employee = await createSession('employee', 'bud-calc-emp');
    const category = await createCategory();
    await createBudget(category.id, 1000);

    const approved = await submitExpense(employee.cookie, { categoryId: category.id, amount: 300 });
    const pending = await submitExpense(employee.cookie, { categoryId: category.id, amount: 150 });
    expect(approved.status).toBe(201);
    expect(pending.status).toBe(201);
    await req(manager.cookie).post(`/api/expenses/${approved.body.data.id}/decision`).send({ action: 'approve' });

    const budgets = await req(admin.cookie).get(`/api/budgets?period=${currentPeriod()}`);
    const row = budgets.body.data.find((b: { category_id: string }) => b.category_id === category.id);
    expect(Number(row.spent)).toBe(300); // pending does not count
    expect(Number(row.remaining)).toBe(700);
    expect(Number(row.used_percent)).toBe(30);

    // rejecting the pending one keeps figures unchanged
    await req(manager.cookie).post(`/api/expenses/${pending.body.data.id}/decision`).send({ action: 'reject' });
    const after = await req(admin.cookie).get(`/api/budgets?period=${currentPeriod()}`);
    const row2 = after.body.data.find((b: { category_id: string }) => b.category_id === category.id);
    expect(Number(row2.spent)).toBe(300);
  });

  it('enforces the budget at approval time with precise details', async () => {
    const admin = await createSession('admin', 'bud-enf');
    const manager = await createSession('manager', 'bud-enf-mgr');
    const employee = await createSession('employee', 'bud-enf-emp');
    const category = await createCategory();
    await createBudget(category.id, 100);

    const first = await submitExpense(employee.cookie, { categoryId: category.id, amount: 80 });
    const second = await submitExpense(employee.cookie, { categoryId: category.id, amount: 50 });
    await req(manager.cookie).post(`/api/expenses/${first.body.data.id}/decision`).send({ action: 'approve' });

    const overBudget = await req(manager.cookie).post(`/api/expenses/${second.body.data.id}/decision`).send({ action: 'approve' });
    expect(overBudget.status).toBe(409);
    expect(overBudget.body.error.message).toMatch(/budget exceeded/i);
    expect(overBudget.body.error.details).toEqual({ budget: 100, committed: 80, requested: 50, period: currentPeriod() });

    // still submitted (nothing partial)
    const still = await req(manager.cookie).get(`/api/expenses/${second.body.data.id}`);
    expect(still.body.data.status).toBe('submitted');

    // raising the budget unblocks it
    const budgets = await req(admin.cookie).get(`/api/budgets?period=${currentPeriod()}`);
    const row = budgets.body.data.find((b: { category_id: string }) => b.category_id === category.id);
    await req(admin.cookie).patch(`/api/budgets/${row.id}`).send({ amount: 500 });
    const retry = await req(manager.cookie).post(`/api/expenses/${second.body.data.id}/decision`).send({ action: 'approve' });
    expect(retry.status).toBe(200);
  });

  it('categories without a budget are never blocked (approval succeeds unlimited)', async () => {
    const manager = await createSession('manager', 'nobud');
    const employee = await createSession('employee', 'nobud-emp');
    const category = await createCategory();
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 999999 });
    const approved = await req(manager.cookie).post(`/api/expenses/${expense.body.data.id}/decision`).send({ action: 'approve' });
    expect(approved.status).toBe(200);
  });

  it('deletes budgets (admin only) and 404s unknown ids', async () => {
    const admin = await createSession('admin', 'bud-del');
    const category = await createCategory();
    const budget = await createBudget(category.id, 500, '2098-05');
    const del = await req(admin.cookie).delete(`/api/budgets/${budget.id}`);
    expect(del.status).toBe(200);
    expect((await req(admin.cookie).delete(`/api/budgets/${budget.id}`)).status).toBe(404);
  });

  it('lists budgets for the requested period only', async () => {
    const admin = await createSession('admin', 'bud-period');
    const category = await createCategory();
    await createBudget(category.id, 100, '2097-03');
    await createBudget(category.id, 200, '2097-04');

    const march = await req(admin.cookie).get('/api/budgets?period=2097-03');
    const row = march.body.data.find((b: { category_id: string; amount: string }) => b.category_id === category.id);
    expect(Number(row.amount)).toBe(100);
    expect(march.body.data.some((b: { category_id: string; amount: string }) => b.category_id === category.id && Number(b.amount) === 200)).toBe(false);
  });
});
