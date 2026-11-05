import request from 'supertest';
import { createApp } from '../app';
import { query } from '../db/pool';
import { hashPassword } from '../lib/password';
import type { Role } from '../modules/auth/types';

export const app = createApp();

let counter = 0;
export function nextId(prefix = 'x'): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  role: Role;
  displayName: string;
}

export async function createUser(role: Role, label = 'user'): Promise<TestUser> {
  const email = `${label}-${nextId()}@budget.test.local`;
  const password = 'TestPass!2345';
  const displayName = `${label}-${counter}`;
  const hash = await hashPassword(password);
  const result = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1,$2,$3,$4) RETURNING id',
    [email, hash, displayName, role]
  );
  return { id: result.rows[0].id, email, password, role, displayName };
}

export async function login(user: TestUser): Promise<string> {
  const res = await request(app)
    .post('/api/auth/login')
    .set('X-Requested-With', 'XMLHttpRequest')
    .send({ email: user.email, password: user.password });
  if (res.status !== 201) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const cookies = (res.headers['set-cookie'] ?? []) as unknown as string[];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

export async function createSession(role: Role, label = 'user') {
  const user = await createUser(role, label);
  const cookie = await login(user);
  return { user, cookie };
}

/** Authenticated request helper (also satisfies the CSRF custom-header rule). */
export function req(cookie?: string) {
  const builder = request(app);
  const make = (method: 'get' | 'post' | 'patch' | 'put' | 'delete') => (path: string) => {
    const test = builder[method](path);
    if (cookie) test.set('Cookie', cookie);
    test.set('X-Requested-With', 'XMLHttpRequest');
    return test;
  };
  return { get: make('get'), post: make('post'), patch: make('patch'), put: make('put'), delete: make('delete') };
}

let adminSessionPromise: Promise<{ user: TestUser; cookie: string }> | null = null;
export function adminSession() {
  if (!adminSessionPromise) adminSessionPromise = createSession('admin', 'setup');
  return adminSessionPromise;
}

export async function createCategory(label = 'Category', active = true): Promise<{ id: string; name: string }> {
  const { cookie } = await adminSession();
  const res = await req(cookie).post('/api/categories').send({
    name: `${label} ${nextId('C')}`,
    description: 'Synthetic test category',
    active
  });
  if (res.status !== 201) throw new Error(`createCategory failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; name: string };
}

export function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7);
}

export async function createBudget(categoryId: string, amount: number, period = currentPeriod()): Promise<{ id: string }> {
  const { cookie } = await adminSession();
  const res = await req(cookie).post('/api/budgets').send({ categoryId, period, amount });
  if (res.status !== 201) throw new Error(`createBudget failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string };
}

/** Submits an expense through the public API and returns the full row. */
export async function submitExpense(
  cookie: string,
  options: { categoryId: string; amount: number; expenseDate?: string; description?: string }
) {
  return req(cookie).post('/api/expenses').send({
    categoryId: options.categoryId,
    amount: options.amount,
    expenseDate: options.expenseDate ?? new Date().toISOString().slice(0, 10),
    description: options.description ?? `Expense ${nextId('E')}`
  });
}
