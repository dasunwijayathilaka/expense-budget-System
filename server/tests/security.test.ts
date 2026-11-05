import { describe, expect, it } from 'vitest';
import { createCategory, createSession, nextId, req, submitExpense } from './helpers';

describe('role authorization (RBAC)', () => {
  it('lets every authenticated role read categories, budgets and the dashboard', async () => {
    for (const role of ['employee', 'manager', 'admin'] as const) {
      const { cookie } = await createSession(role, `read-${role}`);
      expect((await req(cookie).get('/api/categories')).status, role).toBe(200);
      expect((await req(cookie).get('/api/budgets')).status, role).toBe(200);
      expect((await req(cookie).get('/api/dashboard')).status, role).toBe(200);
      expect((await req(cookie).get('/api/expenses')).status, role).toBe(200);
    }
  });

  it('blocks employees and managers from managing categories and budgets (admin only)', async () => {
    for (const role of ['employee', 'manager'] as const) {
      const { cookie } = await createSession(role, `adm-${role}`);
      expect((await req(cookie).post('/api/categories').send({ name: `Nope ${nextId()}` })).status, role).toBe(403);
      expect((await req(cookie).post('/api/budgets').send({ categoryId: nextId(), period: '2026-10', amount: 1 })).status, role).toBe(403);
      expect((await req(cookie).get('/api/auth/users')).status, role).toBe(403);
    }
    const admin = await createSession('admin', 'adm-ok');
    const ok = await req(admin.cookie).post('/api/categories').send({ name: `Allowed ${nextId()}` });
    expect(ok.status).toBe(201);
  });

  it('blocks employees from deciding or reimbursing (approval is manager+)', async () => {
    const employee = await createSession('employee', 'dec-emp');
    const category = await createCategory();
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 25 });
    expect(expense.status).toBe(201);
    const id = expense.body.data.id;
    expect((await req(employee.cookie).post(`/api/expenses/${id}/decision`).send({ action: 'approve' })).status).toBe(403);
    expect((await req(employee.cookie).post(`/api/expenses/${id}/reimburse`)).status).toBe(403);
  });

  it('blocks reimbursement by managers (admin only)', async () => {
    const manager = await createSession('manager', 'reimb-mgr');
    const employee = await createSession('employee', 'reimb-emp');
    const category = await createCategory();
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 30 });
    const approved = await req(manager.cookie).post(`/api/expenses/${expense.body.data.id}/decision`).send({ action: 'approve' });
    expect(approved.status).toBe(200);
    const reimburse = await req(manager.cookie).post(`/api/expenses/${expense.body.data.id}/reimburse`);
    expect(reimburse.status).toBe(403);
  });

  it('never lets a manager decide on their own expense', async () => {
    const manager = await createSession('manager', 'self');
    const category = await createCategory();
    const own = await submitExpense(manager.cookie, { categoryId: category.id, amount: 15 });
    expect(own.status).toBe(201);
    const decision = await req(manager.cookie).post(`/api/expenses/${own.body.data.id}/decision`).send({ action: 'approve' });
    expect(decision.status).toBe(403);
    expect(decision.body.error.message).toMatch(/own expense/i);
  });

  it('returns a validation error for malformed ids instead of leaking internals', async () => {
    const { cookie } = await createSession('employee', 'bad-id');
    const res = await req(cookie).get('/api/expenses/not-a-uuid');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error.details)).toMatch(/Invalid id/i);
  });

  it('applies strict security headers on responses', async () => {
    const { cookie } = await createSession('employee', 'headers');
    const res = await req(cookie).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options'] ?? res.headers['content-security-policy']).toBeTruthy();
    expect(res.headers['referrer-policy']).toBeTruthy();
  });

  it('prevents admins from deactivating or re-roling their own account', async () => {
    const { cookie, user } = await createSession('admin', 'self-admin');
    expect((await req(cookie).patch(`/api/auth/users/${user.id}`).send({ isActive: false })).status).toBe(400);
    expect((await req(cookie).patch(`/api/auth/users/${user.id}`).send({ role: 'employee' })).status).toBe(400);
  });

  it('inactive categories cannot receive new expenses', async () => {
    const admin = await createSession('admin', 'inactive-cat');
    const employee = await createSession('employee', 'inactive-emp');
    const category = await createCategory('Retired');
    await req(admin.cookie).patch(`/api/categories/${category.id}`).send({ active: false });
    const res = await submitExpense(employee.cookie, { categoryId: category.id, amount: 10 });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/inactive/i);
  });

  it('deleting a used category deactivates it instead (history preserved)', async () => {
    const admin = await createSession('admin', 'del-cat');
    const employee = await createSession('employee', 'del-emp');
    const category = await createCategory('Doomed');
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 12 });
    expect(expense.status).toBe(201);
    const del = await req(admin.cookie).delete(`/api/categories/${category.id}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deleted).toBe(false);
    expect(del.body.data.deactivated).toBe(true);
    expect(del.body.data.expenseCount).toBe(1);
    const reread = await req(admin.cookie).get(`/api/expenses/${expense.body.data.id}`);
    expect(reread.body.data.category_name).toContain('Doomed');
  });
});
