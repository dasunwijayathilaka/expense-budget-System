import { describe, expect, it } from 'vitest';
import { createBudget, createCategory, createSession, currentPeriod, req, submitExpense } from './helpers';

interface Dashboard {
  role: string;
  period: string;
  totals: {
    month_total: number;
    submitted: { count: number; total: number };
    approved: { count: number; total: number };
    rejected: { count: number; total: number };
    reimbursed: { count: number; total: number };
    pending: { count: number; total: number };
  };
  budgetUsage: { category_name: string; budget: string; spent: string; remaining: string; used_percent: number }[];
  recent: { id: string; status: string; amount: string }[];
}

describe('dashboard calculations', () => {
  it('aggregates the month by status with budget usage', async () => {
    const admin = await createSession('admin', 'dash');
    const manager = await createSession('manager', 'dash-mgr');
    const employee = await createSession('employee', 'dash-emp');
    const category = await createCategory();
    await createBudget(category.id, 500);

    const approved = await submitExpense(employee.cookie, { categoryId: category.id, amount: 120, description: 'Approved dashboard expense' });
    const pending = await submitExpense(employee.cookie, { categoryId: category.id, amount: 80, description: 'Pending dashboard expense' });
    await req(manager.cookie).post(`/api/expenses/${approved.body.data.id}/decision`).send({ action: 'approve' });

    const data = (await req(admin.cookie).get('/api/dashboard')).body.data as Dashboard;
    expect(data.role).toBe('admin');
    expect(data.period).toBe(currentPeriod());
    expect(data.totals.approved.total).toBeGreaterThanOrEqual(120);
    expect(data.totals.pending.count).toBeGreaterThanOrEqual(1);
    expect(data.totals.pending.total).toBeGreaterThanOrEqual(80);
    expect(data.totals.month_total).toBeCloseTo(
      data.totals.submitted.total + data.totals.approved.total + data.totals.rejected.total + data.totals.reimbursed.total,
      2
    );

    const usage = data.budgetUsage.find((b) => b.category_name === category.name);
    expect(usage).toBeTruthy();
    expect(Number(usage!.budget)).toBe(500);
    expect(Number(usage!.spent)).toBe(120);
    expect(Number(usage!.remaining)).toBe(380);
    expect(Number(usage!.used_percent)).toBe(24);

    // the pending expense appears in recent activity
    expect(data.recent.some((r) => r.id === pending.body.data.id)).toBe(true);
  });

  it('scopes the dashboard to the signed-in employee', async () => {
    const admin = await createSession('admin', 'dash-emp-admin');
    const employee = await createSession('employee', 'dash-scoped');
    const other = await createSession('employee', 'dash-other');
    const category = await createCategory();

    const mine = await submitExpense(employee.cookie, { categoryId: category.id, amount: 55, description: 'My dashboard expense' });
    await submitExpense(other.cookie, { categoryId: category.id, amount: 77, description: 'Other dashboard expense' });

    const employeeData = (await req(employee.cookie).get('/api/dashboard')).body.data as Dashboard;
    expect(employeeData.role).toBe('employee');
    expect(employeeData.totals.submitted.count).toBe(1);
    expect(employeeData.totals.submitted.total).toBe(55);
    expect(employeeData.recent.every((r) => r.id !== undefined)).toBe(true);
    expect(employeeData.recent.some((r) => r.id === mine.body.data.id)).toBe(true);

    const adminData = (await req(admin.cookie).get('/api/dashboard')).body.data as Dashboard;
    expect(adminData.totals.submitted.count).toBeGreaterThanOrEqual(2);
  });

  it('requires authentication', async () => {
    expect((await req().get('/api/dashboard')).status).toBe(401);
  });
});
