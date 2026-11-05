import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ErrorBanner, Field, LoadingBlock, Modal, SuccessBanner } from '../components/ui';
import type { SafeUser } from '../types';

type Role = 'admin' | 'manager' | 'employee';

export default function UsersPage() {
  const { user: me } = useAuth();
  const [items, setItems] = useState<SafeUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({ email: '', displayName: '', role: 'employee' as Role, password: '' });
  const [resetFor, setResetFor] = useState<SafeUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setItems(await api.get<SafeUser[]>('/auth/users'));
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
      await api.post('/auth/users', {
        email: form.email.trim().toLowerCase(),
        displayName: form.displayName.trim(),
        role: form.role,
        password: form.password
      });
      setModalOpen(false);
      setSuccess('User created.');
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const patch = async (id: string, body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      await api.patch(`/auth/users/${id}`, body);
      setSuccess(ok);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (!resetFor) return;
    await patch(resetFor.id, { password: newPassword }, `Password updated for ${resetFor.displayName}.`);
    setResetFor(null);
    setNewPassword('');
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Users</h1>
          <p className="muted">Roles control who can approve expenses and administer the system.</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => {
            setForm({ email: '', displayName: '', role: 'employee', password: '' });
            setFormError('');
            setModalOpen(true);
          }}
        >
          + New user
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

      <div className="card">
        {loading ? (
          <LoadingBlock label="Loading users" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => {
                  const self = u.id === me!.id;
                  return (
                    <tr key={u.id}>
                      <td>
                        {u.displayName}
                        {self && <span className="badge badge-info" style={{ marginLeft: 6 }}>you</span>}
                      </td>
                      <td className="muted">{u.email}</td>
                      <td>
                        <select
                          value={u.role}
                          disabled={busy || self}
                          onChange={(e) => void patch(u.id, { role: e.target.value }, `${u.displayName} is now ${e.target.value}.`)}
                        >
                          <option value="employee">employee</option>
                          <option value="manager">manager</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td>
                        <span className={`badge badge-${u.isActive === false ? 'muted' : 'success'}`}>
                          {u.isActive === false ? 'inactive' : 'active'}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={busy || self}
                            onClick={() =>
                              void patch(
                                u.id,
                                { isActive: u.isActive === false },
                                u.isActive === false ? `${u.displayName} activated.` : `${u.displayName} deactivated.`
                              )
                            }
                          >
                            {u.isActive === false ? 'Activate' : 'Deactivate'}
                          </button>
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setResetFor(u);
                              setNewPassword('');
                            }}
                          >
                            Reset password
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <Modal title="New user" onClose={() => !busy && setModalOpen(false)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={create} noValidate>
            <Field label="Display name" htmlFor="u-name" required>
              <input id="u-name" maxLength={80} required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
            </Field>
            <Field label="Email" htmlFor="u-email" required>
              <input id="u-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <div className="form-row">
              <Field label="Role" htmlFor="u-role" required>
                <select id="u-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                  <option value="employee">employee</option>
                  <option value="manager">manager</option>
                  <option value="admin">admin</option>
                </select>
              </Field>
              <Field label="Temporary password" htmlFor="u-pass" required hint="At least 8 characters">
                <input id="u-pass" type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </Field>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating…' : 'Create user'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {resetFor && (
        <Modal title={`Reset password — ${resetFor.displayName}`} onClose={() => !busy && setResetFor(null)}>
          <Field label="New password" htmlFor="reset-pass" required hint="At least 8 characters">
            <input
              id="reset-pass"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
          <div className="form-actions">
            <button className="btn btn-ghost" onClick={() => setResetFor(null)} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => void resetPassword()} disabled={busy || newPassword.length < 10}>
              {busy ? 'Saving…' : 'Update password'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
