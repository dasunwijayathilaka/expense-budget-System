import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ErrorBanner, Field, LoadingBlock, Modal, SuccessBanner } from '../components/ui';
import type { Category } from '../types';

export default function CategoriesPage() {
  const { user } = useAuth();
  const isAdmin = user!.role === 'admin';
  const [items, setItems] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({ name: '', description: '', active: true });

  const load = async () => {
    setLoading(true);
    try {
      setItems(await api.get<Category[]>('/categories'));
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      await api.post('/categories', {
        name: form.name.trim(),
        description: form.description.trim(),
        active: form.active
      });
      setModalOpen(false);
      setSuccess('Category created.');
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await api.delete(`/categories/${id}`);
      setSuccess('Category deleted.');
      await load();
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
          <h1>Categories</h1>
          <p className="muted">Expense categories used for budgets and reporting.</p>
        </div>
        {isAdmin && (
          <button
            className="btn btn-primary"
            onClick={() => {
              setForm({ name: '', description: '', active: true });
              setFormError('');
              setModalOpen(true);
            }}
          >
            + New category
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      <div className="card">
        {loading ? (
          <LoadingBlock label="Loading categories" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Description</th>
                  <th className="num">Expenses</th>
                  <th>Status</th>
                  {isAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                      No categories yet.
                    </td>
                  </tr>
                )}
                {items.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td className="muted">{c.description || '—'}</td>
                    <td className="num">{c.expense_count ?? 0}</td>
                    <td>
                      <span className={`badge badge-${c.active ? 'success' : 'muted'}`}>
                        {c.active ? 'active' : 'inactive'}
                      </span>
                    </td>
                    {isAdmin && (
                      <td>
                        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void remove(c.id)}>
                          Delete
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <Modal title="New category" onClose={() => !busy && setModalOpen(false)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={create} noValidate>
            <Field label="Name" htmlFor="cat-name" required hint="2–80 characters, must be unique">
              <input
                id="cat-name"
                maxLength={80}
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Description" htmlFor="cat-desc">
              <textarea
                id="cat-desc"
                rows={3}
                maxLength={500}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Active (available for new expenses)
            </label>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating…' : 'Create category'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
