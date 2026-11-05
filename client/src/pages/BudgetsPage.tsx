import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ProgressBar } from '../components/charts';
import { ErrorBanner, Field, LoadingBlock, Modal, SuccessBanner } from '../components/ui';
import type { Budget, Category } from '../types';

const currentPeriod = new Date().toISOString().slice(0, 7);

export default function BudgetsPage() {
  const { user } = useAuth();
  const isAdmin = user!.role === 'admin';
  const [period, setPeriod] = useState(currentPeriod);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({ category_id: '', amount: '', budgetPeriod: currentPeriod });

  const load = async (p = period) => {
    setLoading(true);
    try {
      setBudgets(await api.get<Budget[]>(`/budgets?period=${encodeURIComponent(p)}`));
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(period);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .get<Category[]>('/categories')
      .then((c) => setCategories(c.filter((x) => x.active)))
      .catch(() => undefined);
  }, [isAdmin]);

  const openCreate = () => {
    setForm({ category_id: '', amount: '', budgetPeriod: period });
    setFormError('');
    setModalOpen(true);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      await api.post('/budgets', {
        categoryId: form.category_id,
        period: form.budgetPeriod,
        amount: Number(form.amount)
      });
      setModalOpen(false);
      setSuccess('Budget saved.');
      if (form.budgetPeriod === period) await load(period);
      else setPeriod(form.budgetPeriod);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await api.delete(`/budgets/${id}`);
      setSuccess('Budget deleted.');
      await load(period);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Budgets</h1>
          <p className="muted">Approved and reimbursed spend counts against the budget.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="field-label">Period</span>
            <input type="month" value={period} onChange={(e) => setPeriod(e.target.value || currentPeriod)} />
          </label>
          {isAdmin && (
            <button className="btn btn-primary" onClick={openCreate}>
              + New budget
            </button>
          )}
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      <div className="card">
        {loading ? (
          <LoadingBlock label="Loading budgets" />
        ) : budgets.length === 0 ? (
          <div className="empty-state">
            <h3>No budgets for {period}</h3>
            <p>{isAdmin ? 'Create the first budget for this period.' : 'An administrator can define budgets per category.'}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Category</th>
                  <th className="num">Budget</th>
                  <th className="num">Spent</th>
                  <th className="num">Remaining</th>
                  <th style={{ width: 180 }}>Usage</th>
                  {isAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {budgets.map((b) => {
                  const used = Number(b.used_percent);
                  return (
                    <tr key={b.id}>
                      <td>
                        {b.category_name}
                        {!b.category_active && <span className="badge badge-muted" style={{ marginLeft: 6 }}>inactive</span>}
                      </td>
                      <td className="num">£{Number(b.amount).toFixed(2)}</td>
                      <td className="num">£{Number(b.spent).toFixed(2)}</td>
                      <td className="num" style={{ color: Number(b.remaining) < 0 ? '#dc2626' : undefined }}>
                        £{Number(b.remaining).toFixed(2)}
                      </td>
                      <td>
                        <ProgressBar value={Math.min(1, used / 100)} label={`${b.category_name} ${used}%`} />
                      </td>
                      {isAdmin && (
                        <td>
                          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void remove(b.id)}>
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <Modal title="New budget" onClose={() => !busy && setModalOpen(false)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={create} noValidate>
            <Field label="Category" htmlFor="budget-category" required>
              <select
                id="budget-category"
                required
                value={form.category_id}
                onChange={(e) => setForm({ ...form, category_id: e.target.value })}
              >
                <option value="">Choose a category…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-row">
              <Field label="Amount (£)" htmlFor="budget-amount" required hint="0 disables enforcement for this category">
                <input
                  id="budget-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </Field>
              <Field label="Period" htmlFor="budget-period" required>
                <input
                  id="budget-period"
                  type="month"
                  required
                  value={form.budgetPeriod}
                  onChange={(e) => setForm({ ...form, budgetPeriod: e.target.value })}
                />
              </Field>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save budget'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
