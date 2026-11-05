import { describe, expect, it } from 'vitest';
import { createCategory, createSession, nextId, req, submitExpense } from './helpers';

const today = () => new Date().toISOString().slice(0, 10);

describe('expense management', () => {
  it('submits an expense and returns it fully joined', async () => {
    const employee = await createSession('employee', 'sub');
    const category = await createCategory();
    const res = await submitExpense(employee.cookie, { categoryId: category.id, amount: 42.5, description: 'Client coffee' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('submitted');
    expect(res.body.data.amount).toBe('42.50');
    expect(res.body.data.submitter_name).toBe(employee.user.displayName);
    expect(res.body.data.category_name).toBe(category.name);
    expect(res.body.data.period).toBe(today().slice(0, 7));
  });

  it('validates amount, date, description and category', async () => {
    const employee = await createSession('employee', 'val');
    const category = await createCategory();

    const future = await submitExpense(employee.cookie, { categoryId: category.id, amount: 10, expenseDate: '2099-01-01' });
    expect(future.status).toBe(400);

    const negative = await submitExpense(employee.cookie, { categoryId: category.id, amount: -5 });
    expect(negative.status).toBe(400);

    const overCap = await submitExpense(employee.cookie, { categoryId: category.id, amount: 1_000_001 });
    expect(overCap.status).toBe(400);

    const shortDesc = await submitExpense(employee.cookie, { categoryId: category.id, amount: 5, description: 'x' });
    expect(shortDesc.status).toBe(400);

    const unknownCategory = await submitExpense(employee.cookie, {
      categoryId: '00000000-0000-4000-8000-000000000000',
      amount: 5
    });
    expect(unknownCategory.status).toBe(404);
  });

  it('scopes lists to the employee and hides other people’s expenses (IDOR 404)', async () => {
    const manager = await createSession('manager', 'iso-mgr');
    const emp1 = await createSession('employee', 'iso1');
    const emp2 = await createSession('employee', 'iso2');
    const category = await createCategory();

    const mine = await submitExpense(emp1.cookie, { categoryId: category.id, amount: 20 });
    const theirs = await submitExpense(emp2.cookie, { categoryId: category.id, amount: 30 });
    expect(mine.status).toBe(201);
    expect(theirs.status).toBe(201);

    const emp1List = await req(emp1.cookie).get('/api/expenses?pageSize=100');
    expect(emp1List.body.meta.total).toBe(1);
    expect(emp1List.body.data[0].id).toBe(mine.body.data.id);

    const idor = await req(emp1.cookie).get(`/api/expenses/${theirs.body.data.id}`);
    expect(idor.status).toBe(404);

    const staffList = await req(manager.cookie).get('/api/expenses?scope=all&pageSize=100');
    const ids = staffList.body.data.map((e: { id: string }) => e.id);
    expect(ids).toContain(mine.body.data.id);
    expect(ids).toContain(theirs.body.data.id);
  });

  it('lets employees edit and withdraw while submitted, and guards decided expenses', async () => {
    const employee = await createSession('employee', 'edit');
    const category = await createCategory();
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 50 });

    const edited = await req(employee.cookie).patch(`/api/expenses/${expense.body.data.id}`).send({ amount: 55, description: 'Updated description' });
    expect(edited.status).toBe(200);
    expect(Number(edited.body.data.amount)).toBe(55);

    const withdrawn = await req(employee.cookie).delete(`/api/expenses/${expense.body.data.id}`);
    expect(withdrawn.status).toBe(200);
    expect((await req(employee.cookie).get(`/api/expenses/${expense.body.data.id}`)).status).toBe(404);

    // editing someone else's submitted expense as a non-admin → 404
    const emp2 = await createSession('employee', 'edit-other');
    const theirs = await submitExpense(emp2.cookie, { categoryId: category.id, amount: 10 });
    const sneaky = await req(employee.cookie).patch(`/api/expenses/${theirs.body.data.id}`).send({ amount: 9999 });
    expect(sneaky.status).toBe(404);
  });

  it('runs the full decision lifecycle: approve, reimburse, then locks the row', async () => {
    const manager = await createSession('manager', 'life-mgr');
    const admin = await createSession('admin', 'life-adm');
    const employee = await createSession('employee', 'life-emp');
    const category = await createCategory();
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 80 });

    const approved = await req(manager.cookie).post(`/api/expenses/${expense.body.data.id}/decision`).send({ action: 'approve', note: 'ok' });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe('approved');
    expect(approved.body.data.decided_by).toBe(manager.user.id);

    const double = await req(manager.cookie).post(`/api/expenses/${expense.body.data.id}/decision`).send({ action: 'reject' });
    expect(double.status).toBe(409);

    const reimbursed = await req(admin.cookie).post(`/api/expenses/${expense.body.data.id}/reimburse`);
    expect(reimbursed.status).toBe(200);
    expect(reimbursed.body.data.status).toBe('reimbursed');
    expect(reimbursed.body.data.paid_at).toBeTruthy();

    const editAfter = await req(employee.cookie).patch(`/api/expenses/${expense.body.data.id}`).send({ amount: 1 });
    expect(editAfter.status).toBe(409);
    const withdrawAfter = await req(employee.cookie).delete(`/api/expenses/${expense.body.data.id}`);
    expect(withdrawAfter.status).toBe(409);
    const reimburseTwice = await req(admin.cookie).post(`/api/expenses/${expense.body.data.id}/reimburse`);
    expect(reimburseTwice.status).toBe(409);
  });

  it('supports reject with a decision note and blocks re-decisions', async () => {
    const manager = await createSession('manager', 'rej');
    const employee = await createSession('employee', 'rej-emp');
    const category = await createCategory();
    const expense = await submitExpense(employee.cookie, { categoryId: category.id, amount: 33 });

    const rejected = await req(manager.cookie).post(`/api/expenses/${expense.body.data.id}/decision`).send({ action: 'reject', note: 'Missing receipt' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe('rejected');
    expect(rejected.body.data.decision_note).toBe('Missing receipt');

    const again = await req(manager.cookie).post(`/api/expenses/${expense.body.data.id}/decision`).send({ action: 'approve' });
    expect(again.status).toBe(409);
  });

  it('filters by status, category, date range and pagination', async () => {
    const manager = await createSession('manager', 'filt');
    const employee = await createSession('employee', 'filt-emp');
    const category = await createCategory();
    const other = await createCategory();

    const a = await submitExpense(employee.cookie, { categoryId: category.id, amount: 10, expenseDate: '2025-01-10' });
    const b = await submitExpense(employee.cookie, { categoryId: other.id, amount: 20, expenseDate: '2025-02-15' });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);

    const byCategory = await req(manager.cookie).get(`/api/expenses?scope=all&categoryId=${category.id}`);
    expect(byCategory.body.data.map((e: { id: string }) => e.id)).toEqual([a.body.data.id]);

    const byRange = await req(manager.cookie).get('/api/expenses?scope=all&from=2025-02-01&to=2025-02-28');
    expect(byRange.body.data.map((e: { id: string }) => e.id)).toEqual([b.body.data.id]);

    const byStatus = await req(manager.cookie).get('/api/expenses?scope=all&status=submitted');
    expect(byStatus.body.data.length).toBeGreaterThanOrEqual(2);

    const pageSize = await req(manager.cookie).get('/api/expenses?scope=all&pageSize=1');
    expect(pageSize.body.data).toHaveLength(1);
    expect(pageSize.body.meta.pageSize).toBe(1);
  });
});
