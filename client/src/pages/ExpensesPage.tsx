import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type PageMeta } from '../api';
import { useAuth } from '../auth';
import { ErrorBanner, Field, LoadingBlock, Modal, Pagination, statusBadge, SuccessBanner } from '../components/ui';
import type { Category, Expense, ExpenseStatus } from '../types';

const STATUSES: ExpenseStatus[] = ['submitted', 'approved', 'rejected', 'reimbursed'];

export default function ExpensesPage() {
  const { user } = useAuth();
  const isStaff = user!.role !== 'employee';

  const [items, setItems] = useState<Expense[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, pageSize: 15, total: 0, totalPages: 1 });
  const [categories, setCategories] = useState<Category[]>([]);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [scope, setScope] = useState<'mine' | 'all'>(user!.role === 'employee' ? 'mine' : 'all');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({
    category_id: '',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    description: '',
    note: ''
  });

  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '15', scope });
      if (status) params.set('status', status);
      const res = await api.list<Expense>(`/expenses?${params.toString()}`);
      setItems(res.data);
      setMeta(res.meta);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status, scope]);

  useEffect(() => {
    api
      .list<Category>('/categories?all=1&perPage=100')
      .then((r) => setCategories(r.data))
      .catch(() => undefined);
  }, []);

  const openSubmit = () => {
    setForm({
      category_id: '',
      amount: '',
      expense_date: new Date().toISOString().slice(0, 10),
      description: '',
      note: ''
    });
    setFormError('');
    setModalOpen(true);
  };

  const submitExpense = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      await api.post('/expenses', {
        categoryId: form.category_id,
        amount: Number(form.amount),
        expenseDate: form.expense_date,
        description: form.description,
        note: form.note || undefined
      });
      setModalOpen(false);
      setSuccess('Expense submitted for approval.');
      setPage(1);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const decide = async (decision: 'approved' | 'rejected') => {
    if (!decisionId) return;
    setBusy(true);
    setDecisionError('');
    try {
      await api.post(`/expenses/${decisionId}/decision`, {
        action: decision === 'approved' ? 'approve' : 'reject',
        note: decisionNote || ''
      });
      setDecisionId(null);
      setDecisionNote('');
      setSuccess(decision === 'approved' ? 'Expense approved.' : 'Expense rejected.');
      await load();
    } catch (err) {
      setDecisionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: string) => {
    setBusy(true);
    try {
      await api.delete(`/expenses/${id}`);
      setSuccess('Expense withdrawn.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reimburse = async (id: string) => {
    setBusy(true);
    try {
      await api.post(`/expenses/${id}/reimburse`);
      setSuccess('Expense marked as reimbursed.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const decisionExpense = items.find((x) => x.id === decisionId) ?? null;
  const pendingOnPage = items.filter((x) => x.status === 'submitted').length;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{isStaff ? 'Expenses' : 'My expenses'}</h1>
          <p className="muted">
            {meta.total} total
            {isStaff && pendingOnPage > 0 ? ` · ${pendingOnPage} awaiting decision on this page` : ''}
          </p>
        </div>
        <button className="btn btn-primary" onClick={openSubmit}>
          + Submit expense
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      <div className="filters-bar">
        {isStaff && (
          <label>
            <span className="field-label" style={{ marginRight: 6 }}>
              Scope
            </span>
            <select
              id="scope-filter"
              aria-label="Scope"
              value={scope}
              onChange={(e) => {
                setPage(1);
                setScope(e.target.value as 'mine' | 'all');
              }}
            >
              <option value="mine">My submissions</option>
              <option value="all">Everyone</option>
            </select>
          </label>
        )}
        <label>
          <span className="field-label" style={{ marginRight: 6 }}>
            Status
          </span>
          <select
            id="status-filter"
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
          >
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-ghost btn-sm" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      <div className="card">
        {loading ? (
          <LoadingBlock label="Loading expenses" />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Submitter</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th className="num">Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                        No expenses match these filters.
                      </td>
                    </tr>
                  )}
                  {items.map((x) => (
                    <tr key={x.id}>
                      <td>{x.expense_date}</td>
                      <td>{x.submitter_name}</td>
                      <td>{x.category_name}</td>
                      <td style={{ maxWidth: 280 }}>{x.description}</td>
                      <td className="num">£{Number(x.amount).toFixed(2)}</td>
                      <td>{statusBadge(x.status)}</td>
                      <td>
                        <div className="table-actions">
                          {isStaff && x.status === 'submitted' && (
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                setDecisionId(x.id);
                                setDecisionNote('');
                                setDecisionError('');
                              }}
                            >
                              Decide
                            </button>
                          )}
                          {x.submitter_id === user!.id && x.status === 'submitted' && (
                            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void withdraw(x.id)}>
                              Withdraw
                            </button>
                          )}
                          {user!.role === 'admin' && x.status === 'approved' && (
                            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void reimburse(x.id)}>
                              Mark paid
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={meta} onChange={setPage} />
          </>
        )}
      </div>

      {modalOpen && (
        <Modal title="Submit an expense" onClose={() => !submitting && setModalOpen(false)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={submitExpense} noValidate>
            <Field label="Category" htmlFor="category" required>
              <select
                id="category"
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
              <Field label="Amount (£)" htmlFor="amount" required>
                <input
                  id="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </Field>
              <Field label="Expense date" htmlFor="date" required>
                <input
                  id="date"
                  type="date"
                  required
                  value={form.expense_date}
                  onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Description" htmlFor="desc" required>
              <input
                id="desc"
                maxLength={300}
                required
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <Field label="Note (optional)" htmlFor="note" hint="Supporting context for the approver">
              <textarea
                id="note"
                rows={3}
                maxLength={500}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit expense'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {decisionId && (
        <Modal title="Decide expense" onClose={() => !busy && setDecisionId(null)}>
          <ErrorBanner message={decisionError} onDismiss={() => setDecisionError('')} />
          {decisionExpense && (
            <div className="detail-grid">
              <div className="detail-item">
                <span className="detail-label">Amount</span> £{Number(decisionExpense.amount).toFixed(2)}
              </div>
              <div className="detail-item">
                <span className="detail-label">Category</span> {decisionExpense.category_name}
              </div>
              <div className="detail-item" style={{ gridColumn: '1 / -1' }}>
                <span className="detail-label">Description</span> {decisionExpense.description}
              </div>
            </div>
          )}
          <Field label="Decision note (optional)" htmlFor="decision-note">
            <textarea
              id="decision-note"
              rows={3}
              maxLength={300}
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
            />
          </Field>
          <div className="form-actions">
            <button className="btn btn-ghost" onClick={() => setDecisionId(null)} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={() => void decide('rejected')} disabled={busy}>
              Reject
            </button>
            <button className="btn btn-primary" onClick={() => void decide('approved')} disabled={busy}>
              Approve
            </button>
          </div>
          <p className="muted" style={{ fontSize: '0.82rem' }}>
            Approving allows an admin to mark it reimbursed. Rejecting records your note and the decision maker.
          </p>
        </Modal>
      )}
    </div>
  );
}
