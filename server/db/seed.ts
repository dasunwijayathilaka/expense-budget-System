import { pool, query } from './pool';
import { hashPassword } from '../lib/password';

const PASSWORD: string = (() => {
  const value = process.env.ADMIN_PASSWORD;
  if (!value || value.length < 16) {
    throw new Error('ADMIN_PASSWORD must be set and at least 16 characters long.');
  }
  return value;
})();

function requireSeedPassword(name: string): string {
  const value = process.env[name];
  if (!value || value.length < 16) {
    throw new Error(`${name} must be configured with at least 16 characters.`);
  }
  return value;
}

const MANAGER_PASSWORD = requireSeedPassword('SEED_MANAGER_PASSWORD');
const EMP1_PASSWORD = requireSeedPassword('SEED_EMPLOYEE1_PASSWORD');
const EMP2_PASSWORD = requireSeedPassword('SEED_EMPLOYEE2_PASSWORD');

if (new Set([PASSWORD, MANAGER_PASSWORD, EMP1_PASSWORD, EMP2_PASSWORD]).size !== 4) {
  throw new Error('All four seed account passwords must be different.');
}

async function ensureUser(email: string, displayName: string, role: string, password: string): Promise<string> {
  const existing = await query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const hash = await hashPassword(password);
  const inserted = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [email.toLowerCase(), hash, displayName, role]
  );
  return inserted.rows[0].id;
}

async function ensureCategory(name: string, description: string, adminId: string): Promise<string> {
  const existing = await query<{ id: string }>('SELECT id FROM expense_categories WHERE lower(name) = lower($1)', [name]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const inserted = await query<{ id: string }>(
    'INSERT INTO expense_categories (name, description, created_by) VALUES ($1, $2, $3) RETURNING id',
    [name, description, adminId]
  );
  return inserted.rows[0].id;
}

async function ensureBudget(categoryId: string, period: string, amount: number, adminId: string): Promise<void> {
  const existing = await query('SELECT 1 FROM budgets WHERE category_id = $1 AND period = $2', [categoryId, period]);
  if (existing.rows.length > 0) return;
  await query('INSERT INTO budgets (category_id, period, amount, created_by) VALUES ($1, $2, $3, $4)', [
    categoryId,
    period,
    amount,
    adminId
  ]);
}

async function ensureExpense(
  submitter: string,
  categoryId: string,
  amount: number,
  date: string,
  description: string,
  status: string,
  decider?: string
): Promise<void> {
  const existing = await query(
    'SELECT 1 FROM expenses WHERE submitter_id = $1 AND description = $2 AND expense_date = $3',
    [submitter, description, date]
  );
  if (existing.rows.length > 0) return;
  await query(
    `INSERT INTO expenses (submitter_id, category_id, amount, expense_date, description, status, decided_by, decided_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [submitter, categoryId, amount, date, description, status, decider ?? null, status === 'submitted' ? null : new Date()]
  );
}

function dayOffset(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  const period = new Date().toISOString().slice(0, 7);
  const prev = new Date(Date.now() - 31 * 86400_000).toISOString().slice(0, 7);

  const admin = await ensureUser('admin@budget.local', 'Avery Admin', 'admin', PASSWORD);
  const manager = await ensureUser('manager@budget.local', 'Morgan Manager', 'manager', MANAGER_PASSWORD);
  const emp1 = await ensureUser('employee1@budget.local', 'Eli Employee', 'employee', EMP1_PASSWORD);
  const emp2 = await ensureUser('employee2@budget.local', 'Erin Employee', 'employee', EMP2_PASSWORD);

  const travel = await ensureCategory('Travel', 'Flights, taxis, accommodation', admin);
  const meals = await ensureCategory('Meals', 'Client meals and team lunches', admin);
  const software = await ensureCategory('Software', 'SaaS subscriptions and licences', admin);
  const office = await ensureCategory('Office Supplies', 'Stationery and equipment', admin);

  await ensureBudget(travel, period, 5000, admin);
  await ensureBudget(meals, period, 1200, admin);
  await ensureBudget(software, period, 2500, admin);
  await ensureBudget(office, period, 800, admin);
  await ensureBudget(travel, prev, 5000, admin);

  await ensureExpense(emp1, travel, 480.5, dayOffset(-2), 'Client site visit flights', 'submitted');
  await ensureExpense(emp1, meals, 86.4, dayOffset(-3), 'Team lunch', 'approved', manager);
  await ensureExpense(emp2, software, 240, dayOffset(-5), 'Design tool monthly licence', 'reimbursed', admin);
  await ensureExpense(emp2, travel, 1299, dayOffset(-6), 'Conference trip deposit', 'submitted');
  await ensureExpense(emp2, office, 54.99, dayOffset(-7), 'Monitor stand', 'rejected', manager);
  await ensureExpense(emp1, meals, 42, dayOffset(-1), 'Coffee meeting', 'submitted');

  console.log(`Seeded 4 categories, 5 budgets (${period} + previous), 6 expenses.`);
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (error) => {
    console.error(error);
    await pool.end();
    process.exit(1);
  });
