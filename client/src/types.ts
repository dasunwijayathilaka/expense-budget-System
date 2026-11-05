export type ExpenseStatus = 'submitted' | 'approved' | 'rejected' | 'reimbursed';

export interface Category {
  id: string;
  name: string;
  description: string;
  active: boolean;
  created_at?: string;
  expense_count?: number;
}

export interface Budget {
  id: string;
  category_id: string;
  category_name: string;
  category_active: boolean;
  period: string;
  amount: string;
  spent: string;
  remaining: string;
  used_percent: number | string;
}

export interface Expense {
  id: string;
  submitter_id: string;
  category_id: string;
  amount: string;
  expense_date: string;
  description: string;
  note: string;
  status: ExpenseStatus;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  category_name: string;
  submitter_name: string;
  submitter_email: string;
  decided_by_name: string | null;
  period: string;
}

export interface DashboardData {
  role: 'admin' | 'manager' | 'employee';
  period: string;
  totals: {
    month_total: number;
    submitted: { count: number; total: number };
    approved: { count: number; total: number };
    rejected: { count: number; total: number };
    reimbursed: { count: number; total: number };
    pending: { count: number; total: number };
  };
  budgetUsage: { category_name: string; budget: string; spent: string; remaining: string; used_percent: number | string }[];
  recent: { id: string; amount: string; status: ExpenseStatus; expense_date: string; created_at: string; category_name: string; submitter_name: string; description: string }[];
}

export interface SafeUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'manager' | 'employee';
  isActive?: boolean;
}
