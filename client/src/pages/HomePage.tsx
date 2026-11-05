import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { DonutChart, ProgressBar } from '../components/charts';
import { ErrorBanner, LoadingBlock, StatCard, statusBadge } from '../components/ui';
import type { DashboardData, ExpenseStatus } from '../types';

const STATUS_COLORS: Record<ExpenseStatus, string> = {
  submitted: '#f59e0b',
  approved: '#2563eb',
  rejected: '#dc2626',
  reimbursed: '#16a34a',
};

export default function HomePage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .get<DashboardData>('/dashboard')
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  if (loading) return <LoadingBlock label="Loading dashboard" />;
  if (error || !data) {
    return (
      <ErrorBanner
        message={error || 'The dashboard returned no data.'}
        onDismiss={() => setError('')}
      />
    );
  }

  const d = data;
  const slices = (['submitted', 'approved', 'rejected', 'reimbursed'] as ExpenseStatus[]).map((s) => ({
    label: s.charAt(0).toUpperCase() + s.slice(1),
    value: Number(d.totals[s].total),
    color: STATUS_COLORS[s],
  }));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">
            {user!.role === 'employee' ? 'Your personal spending' : `All expenses · period ${d.period}`}
          </p>
        </div>
        <Link to="/expenses" className="btn btn-primary">
          Submit an expense
        </Link>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <div className="stats-grid">
        <StatCard label="This month" value={`£${Number(d.totals.month_total).toFixed(2)}`} hint={`created in ${d.period}`} />
        <StatCard
          label="Awaiting decision"
          value={d.totals.pending.count}
          hint={`£${Number(d.totals.pending.total).toFixed(2)} submitted`}
          tone="warning"
        />
        <StatCard
          label="Approved"
          value={d.totals.approved.count}
          hint={`£${Number(d.totals.approved.total).toFixed(2)} awaiting payment`}
          tone="info"
        />
        <StatCard
          label="Reimbursed"
          value={d.totals.reimbursed.count}
          hint={`£${Number(d.totals.reimbursed.total).toFixed(2)} paid out`}
          tone="success"
        />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2>Spending by status</h2>
            <span className="muted" style={{ fontSize: '0.8rem' }}>
              all time
            </span>
          </div>
          <DonutChart slices={slices} centerLabel="total spend" />
        </div>

        <div className="card">
          <div className="card-header">
            <h2>Budget usage</h2>
            <Link to="/budgets" className="btn btn-ghost btn-sm">
              View budgets
            </Link>
          </div>
          {d.budgetUsage.length === 0 ? (
            <p className="muted">No budgets defined for this period yet.</p>
          ) : (
            d.budgetUsage.map((b) => (
              <div key={b.category_name} className="budget-row" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 4 }}>
                  <strong>{b.category_name}</strong>
                  <span className="muted">
                    £{Number(b.spent).toFixed(0)} / £{Number(b.budget).toFixed(0)} · £
                    {Number(b.remaining).toFixed(0)} left
                  </span>
                </div>
                <ProgressBar value={Math.min(1, Number(b.used_percent) / 100)} label={b.category_name} />
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2>Recent expenses</h2>
          <Link to="/expenses" className="btn btn-ghost btn-sm">
            View all
          </Link>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Description</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {d.recent.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                    No expenses yet.
                  </td>
                </tr>
              )}
              {d.recent.map((e) => (
                <tr key={e.id}>
                  <td>{e.expense_date}</td>
                  <td>{e.category_name}</td>
                  <td>{e.description}</td>
                  <td className="num">£{Number(e.amount).toFixed(2)}</td>
                  <td>{statusBadge(e.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
