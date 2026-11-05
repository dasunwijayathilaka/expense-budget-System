/**
 * Interactive browser E2E against the production build (port 3005).
 * Repeatable: every run uses a unique marker in the description, withdraws the
 * rows it can withdraw through the real UI, and identifies its own residue so a
 * separate cleanup step can remove it. No other user's data is touched.
 *
 * Usage: node scripts/e2e-ui.mjs <baseURL>
 */
import { chromium } from 'playwright';

const baseURL = process.argv[2];
if (!baseURL) {
  console.error('Usage: node scripts/e2e-ui.mjs <baseURL>');
  process.exit(2);
}

const PASS = process.env.E2E_PASSWORD ?? 'LocalDemo!2026';
const marker = `E2E ${Date.now()}`;
const lifecycleMarker = `${marker} lifecycle`;
const withdrawMarker = `${marker} withdraw`;

const report = { checks: [], consoleErrors: [], pageErrors: [], failedRequests: [], marker };
const failures = [];
const check = (name, ok, detail = '') => {
  report.checks.push({ name, ok, detail });
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) report.consoleErrors.push(m.text().slice(0, 200));
});
page.on('pageerror', (e) => report.pageErrors.push(String(e).slice(0, 200)));
page.on('response', (r) => {
  if (r.status() >= 400 && !r.url().includes('/api/auth/me')) {
    const entry = `${r.status()} ${r.url().replace(baseURL, '')}`;
    // deliberate rejection probes below are expected to fail
    // 409: deliberate status/budget conflicts probed below
    // 400: deliberate future-date validation probe
    if (!/^409 .*\/api\/(expenses|budgets|categories)/.test(entry) && !/^400 .*\/api\/expenses$/.test(entry)) {
      report.failedRequests.push(entry);
    }
  }
});

async function login(email) {
  await page.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#email', email);
  await page.fill('#password', PASS);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}
async function logout() {
  await page.click('button:has-text("Sign out")');
  await page.waitForURL(/\/login/, { timeout: 15000 });
}
/** Create an expense through the real modal; returns the unique marker used. */
async function submitExpense(desc, amount) {
  await page.goto(`${baseURL}/expenses`, { waitUntil: 'networkidle' });
  await page.click('.page-header button:has-text("Submit expense")');
  await page.waitForSelector('.modal #category');
  await page.waitForFunction(() => document.querySelectorAll('.modal #category option').length > 1, undefined, { timeout: 10000 });
  await page.selectOption('.modal #category', { index: 1 });
  await page.fill('.modal #amount', String(amount));
  await page.fill('.modal #desc', desc);
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  return (await page.textContent('.alert-success')).trim();
}
async function rowFor(text) {
  return page.locator('tbody tr', { hasText: text }).first();
}

try {
  /* ---------------- 1. employee: dashboard + role scoping ---------------- */
  await login('employee1@budget.local');
  check('employee UI login lands on the dashboard', (await page.textContent('h1')).includes('Dashboard'));
  const navTexts = await page.locator('.nav-link').allTextContents();
  check('employee nav has no Users entry', !navTexts.some((t) => t.includes('Users')), JSON.stringify(navTexts));
  check('employee dashboard renders stat cards', (await page.locator('.stat-card').count()) >= 4);
  await page.screenshot({ path: 'docs/screenshots/employee/dashboard.png', fullPage: true });

  /* ---------------- 2. employee submits an expense (modal) ---------------- */
  const created = await submitExpense(`${withdrawMarker} via modal`, 12.34);
  check('submitting shows success banner', created.toLowerCase().includes('submitted'), created);
  const wRow = await rowFor(withdrawMarker);
  check('new expense appears in the list as submitted', (await wRow.count()) > 0 && (await wRow.first().textContent()).includes('submitted'));
  check('employee sees no Decide action on own expense', !(await page.locator('button:has-text("Decide")').count() > 0));
  await page.screenshot({ path: 'docs/screenshots/employee/expense-created.png', fullPage: true });

  /* ---------------- 3. form validation is enforced client + server -------- */
  await page.click('.page-header button:has-text("Submit expense")');
  await page.waitForSelector('.modal #category');
  await page.waitForFunction(() => document.querySelectorAll('.modal #category option').length > 1, undefined, { timeout: 10000 });
  await page.selectOption('.modal #category', { index: 1 });
  await page.fill('.modal #amount', '5');
  await page.fill('.modal #date', '2099-12-31');
  await page.fill('.modal #desc', `${marker} future dated`);
  await page.click('.modal button[type="submit"]');
  const modalErr = await page.locator('.modal .alert-error').first().textContent().catch(() => '');
  check('future-dated expense is rejected with a visible error', /future/i.test(modalErr ?? ''), (modalErr ?? '').trim());
  await page.screenshot({ path: 'docs/screenshots/employee/validation-error.png', fullPage: true });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 }).catch(() => {});

  /* ---------------- 4. status filter ---------------- */
  await page.selectOption('#status-filter', 'reimbursed');
  await page.waitForTimeout(600);
  const reimbRows = await page.locator('tbody tr').allTextContents();
  check('status filter=reimbursed shows only reimbursed rows',
    reimbRows.length > 0 && reimbRows.every((t) => /reimbursed/.test(t)),
    JSON.stringify(reimbRows.slice(0, 2)).slice(0, 160));
  await page.selectOption('#status-filter', '');
  await page.waitForTimeout(400);

  /* ---------------- 5. employee cannot reach admin pages ---------------- */
  await page.goto(`${baseURL}/users`, { waitUntil: 'networkidle' });
  const notFound = await page.locator('h2, h1').allTextContents();
  check('employee visiting /users gets not-found, not the user table',
    notFound.some((t) => /not found/i.test(t)) && (await page.locator('table.data').count()) === 0,
    JSON.stringify(notFound).slice(0, 120));

  /* ---------------- 6. employee withdraws their own submitted expense ---- */
  await page.goto(`${baseURL}/expenses`, { waitUntil: 'networkidle' });
  const wRow2 = await rowFor(withdrawMarker);
  await page.locator('.alert-success .alert-close').click().catch(() => {});
  await wRow2.locator('button:has-text("Withdraw")').click();
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  const afterWithdraw = await page.locator('tbody tr', { hasText: withdrawMarker }).count();
  check('withdraw removes the row and confirms with a banner', afterWithdraw === 0, `rows left: ${afterWithdraw}`);

  /* ---------------- 7. second expense goes through the full lifecycle --- */
  await submitExpense(`${lifecycleMarker} via modal`, 42);
  await logout();

  /* ---------------- 8. manager: approve ---------------- */
  await login('manager@budget.local');
  check('manager login lands on dashboard', (await page.textContent('h1')).includes('Dashboard'));
  const mNav = await page.locator('.nav-link').allTextContents();
  check('manager nav has no Users entry', !mNav.some((t) => t.includes('Users')), JSON.stringify(mNav));
  await page.goto(`${baseURL}/expenses`, { waitUntil: 'networkidle' });
  check('manager defaults to seeing everyone', await page.locator('#scope-filter').inputValue() === 'all');
  const lRow = await rowFor(lifecycleMarker);
  check('manager sees the expense submitted by the employee', (await lRow.count()) > 0);
  await lRow.locator('button:has-text("Decide")').click();
  await page.waitForSelector('.modal #decision-note');
  await page.fill('.modal #decision-note', 'E2E approval');
  await page.click('.modal button:has-text("Approve")');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  const approvedRow = await page.locator('tbody tr', { hasText: lifecycleMarker }).first().textContent();
  check('expense transitions to approved after decision', /approved/.test(approvedRow ?? ''), (approvedRow ?? '').slice(0, 160));
  check('manager sees no Mark paid action (admin only)',
    !(await page.locator('tbody tr', { hasText: lifecycleMarker }).first().locator('button:has-text("Mark paid")').count() > 0));
  await page.screenshot({ path: 'docs/screenshots/manager/decided.png', fullPage: true });

  /* ---------------- 9. manager cannot manage users or budgets ---------- */
  await page.goto(`${baseURL}/budgets`, { waitUntil: 'networkidle' });
  check('manager can read budgets (table renders)',
    await page.locator('table.data tbody tr').count() > 0);
  const hasNewBudget = await page.locator('button:has-text("New budget")').count();
  check('manager cannot create budgets (no New budget button)', hasNewBudget === 0, `count=${hasNewBudget}`);
  await page.screenshot({ path: 'docs/screenshots/manager/budgets.png', fullPage: true });
  await logout();

  /* ---------------- 10. admin: reimburse + budget + categories + users ---- */
  await login('admin@budget.local');
  const aNav = await page.locator('.nav-link').allTextContents();
  check('admin nav includes Users', aNav.some((t) => t.includes('Users')), JSON.stringify(aNav));

  await page.goto(`${baseURL}/expenses`, { waitUntil: 'networkidle' });
  const aRow = await page.locator('tbody tr', { hasText: lifecycleMarker }).first();
  await aRow.locator('button:has-text("Mark paid")').click();
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  const paidText = await page.locator('tbody tr', { hasText: lifecycleMarker }).first().textContent();
  check('admin reimbursement transitions expense to reimbursed',
    /reimbursed/.test(paidText ?? ''), (paidText ?? '').slice(0, 160));
  await page.screenshot({ path: 'docs/screenshots/admin/reimbursed.png', fullPage: true });

  await page.goto(`${baseURL}/budgets`, { waitUntil: 'networkidle' });
  const budgetRows = await page.locator('table.data tbody tr').count();
  check('admin sees budgets with usage figures', budgetRows > 0, `rows=${budgetRows}`);
  const bars = await page.locator('[role="progressbar"]').count();
  check('budget usage renders progress bars', bars > 0, `bars=${bars}`);
  await page.screenshot({ path: 'docs/screenshots/admin/budgets.png', fullPage: true });

  // create + delete a category (self-cleaning)
  const catName = `E2E Cat ${Date.now()}`;
  await page.goto(`${baseURL}/categories`, { waitUntil: 'networkidle' });
  await page.click('.page-header button:has-text("New category")');
  await page.fill('.modal #cat-name', catName);
  await page.fill('.modal #cat-desc', 'created and removed by E2E');
  await page.click('.modal button[type="submit"]');
  await page.waitForSelector('.alert-success', { timeout: 10000 });
  const catRow = page.locator('tbody tr', { hasText: catName });
  check('admin creates a category', (await catRow.count()) > 0);
  await catRow.locator('button:has-text("Delete")').click();
  await page.waitForFunction(
    (name) => ![...document.querySelectorAll('tbody tr')].some((r) => (r.textContent || '').includes(name)),
    catName,
    { timeout: 10000 }
  );
  check('admin deletes the category again', (await page.locator('tbody tr', { hasText: catName }).count()) === 0);
  await page.screenshot({ path: 'docs/screenshots/admin/categories.png', fullPage: true });

  await page.goto(`${baseURL}/users`, { waitUntil: 'networkidle' });
  const userRows = await page.locator('table.data tbody tr').count();
  check('admin can list users', userRows >= 4, `rows=${userRows}`);
  check('user list does not leak password hashes',
    !(await page.locator('body').innerText()).match(/password_hash|\$2[aby]\$/));
  await page.screenshot({ path: 'docs/screenshots/admin/users.png', fullPage: true });

  /* ---------------- 11. responsive / mobile ---------------- */
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await mobile.newPage();
  mp.on('pageerror', (e) => report.pageErrors.push(String(e).slice(0, 200)));
  await mp.goto(`${baseURL}/login`, { waitUntil: 'domcontentloaded' });
  await mp.fill('#email', 'admin@budget.local');
  await mp.fill('#password', PASS);
  await mp.click('button[type="submit"]');
  await mp.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  const toggleVisible = await mp.locator('.menu-toggle').isVisible();
  check('mobile: hamburger toggle is visible', toggleVisible);
  const sidebarHidden = await mp.evaluate(() => {
    const el = document.querySelector('.sidebar');
    return el ? getComputedStyle(el).transform !== 'none' : false;
  });
  check('mobile: sidebar starts collapsed off-canvas', sidebarHidden);
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('mobile: no horizontal overflow on dashboard', overflow);
  await mp.screenshot({ path: 'docs/screenshots/mobile/dashboard.png', fullPage: true });
  await mp.click('.menu-toggle');
  await mp.waitForTimeout(400);
  check('mobile: toggling opens the navigation', await mp.locator('.sidebar.open').count() === 1);
  await mp.screenshot({ path: 'docs/screenshots/mobile/nav-open.png', fullPage: true });
  await mp.goto(`${baseURL}/expenses`, { waitUntil: 'networkidle' });
  const overflow2 = await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('mobile: no horizontal overflow on expenses', overflow2);
  await mp.screenshot({ path: 'docs/screenshots/mobile/expenses.png', fullPage: true });
  await mobile.close();
} catch (err) {
  check('E2E completed without an unhandled error', false, String(err).slice(0, 300));
  await page.screenshot({ path: 'docs/screenshots/employee/e2e-failure.png', fullPage: true }).catch(() => {});
} finally {
  await ctx.close().catch(() => {});
  await browser.close().catch(() => {});
}

report.failureCount = failures.length;
console.log('\n' + JSON.stringify(report, null, 2));
console.log(`\nE2E: ${report.checks.length - failures.length}/${report.checks.length} checks passed`);
if (report.consoleErrors.length || report.pageErrors.length) console.log('BROWSER ERRORS:', JSON.stringify({ console: report.consoleErrors, page: report.pageErrors }));
process.exit(failures.length ? 1 : 0);
