<p align="center">
  <img src="docs/readme-assets/budgetbook-hero.png" alt="BudgetBook — QA portfolio project 05, responsive expense and budget management" width="100%" />
</p>

<h1 align="center">BudgetBook</h1>
<p align="center"><strong>Expense & Budget Management System</strong><br />A role-aware workspace for tracking spending, managing budgets, and moving expenses from submission to reimbursement.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Project-QA%20Portfolio%2005-0C7E67?style=flat-square" alt="QA Portfolio Project 05" />
  <img src="https://img.shields.io/badge/TypeScript-React%20%2B%20Node.js-3178C6?style=flat-square" alt="TypeScript, React and Node.js" />
  <img src="https://img.shields.io/badge/Database-PostgreSQL-336791?style=flat-square" alt="PostgreSQL database" />
  <img src="https://img.shields.io/badge/Tests-37%20passed-168B65?style=flat-square" alt="37 local automated tests passed" />
  <img src="https://img.shields.io/badge/License-MIT-F2BA49?style=flat-square" alt="MIT licensed" />
</p>

<p align="center">
  <a href="#overview">Overview</a> ·
  <a href="#visual-showcase">Showcase</a> ·
  <a href="#features">Features</a> ·
  <a href="#getting-started">Get started</a> ·
  <a href="#quality-assurance">QA & tests</a> ·
  <a href="#security-notes">Security</a> ·
  <a href="#documentation">Documentation</a>
</p>

---

## Visual showcase

<p align="center">
  <img src="docs/readme-assets/budgetbook-showcase.png" alt="BudgetBook real interface screenshot collage: expense approvals, dashboards, budgets, users, and mobile screens" width="100%" />
</p>

> **Actual UI captures.** These screenshots show a locally run demonstration with test users, illustrative expense records, and sample categories. They do not imply a publicly hosted application or production data.

<details>
<summary><b>View all 12 original screenshots</b></summary>
<br />

### Admin experience

| Budgets | Expense approval and reimbursement |
|:--:|:--:|
| <img src="docs/screenshots/admin/budgets.png" alt="Admin budget and spending table" width="100%" /> | <img src="docs/screenshots/admin/reimbursed.png" alt="Admin expense and reimbursement workflow" width="100%" /> |

| Categories | User and role management |
|:--:|:--:|
| <img src="docs/screenshots/admin/categories.png" alt="Admin expense category management" width="100%" /> | <img src="docs/screenshots/admin/users.png" alt="Admin user management view" width="100%" /> |

### Employee experience

| Personal spending | My expenses |
|:--:|:--:|
| <img src="docs/screenshots/employee/dashboard.png" alt="Employee personal spending dashboard" width="100%" /> | <img src="docs/screenshots/employee/expense-created.png" alt="Employee expense submission and history" width="100%" /> |

<p align="center"><b>Expense validation</b><br />
  <img src="docs/screenshots/employee/validation-error.png" alt="Expense form showing validation feedback" width="70%" />
</p>

### Manager experience

| Budget visibility | Expense decisions |
|:--:|:--:|
| <img src="docs/screenshots/manager/budgets.png" alt="Manager budget overview" width="100%" /> | <img src="docs/screenshots/manager/decided.png" alt="Manager approving expenses" width="100%" /> |

### Responsive mobile experience

| Dashboard | Expenses | Navigation |
|:--:|:--:|:--:|
| <img src="docs/screenshots/mobile/dashboard.png" alt="Mobile spending dashboard" width="100%" /> | <img src="docs/screenshots/mobile/expenses.png" alt="Mobile expense listing" width="100%" /> | <img src="docs/screenshots/mobile/nav-open.png" alt="Mobile navigation menu" width="100%" /> |

</details>

## Overview

**BudgetBook** is a full-stack expense and budget management project built as a software quality assurance portfolio demonstration. It combines role-based workflows, persistent financial records, responsive UI, and automated verification of important business rules.

The experience supports employee expense submission, manager review, administrator reimbursement tracking, budget management, and reporting by category and status. It is designed for **local demonstration and QA practice**, not presented as a live financial service.

### At a glance

| Area | Implementation |
|---|---|
| **Frontend** | React, TypeScript, Vite, responsive CSS |
| **Backend** | Node.js, TypeScript, Express API |
| **Persistence** | PostgreSQL with migration and seed scripts |
| **Authentication** | Session-based sign-in and HTTP-only cookies |
| **Authorization** | Server-enforced administrator, manager, and employee roles |
| **Validation** | Input validation and workflow constraints |
| **Automated verification** | Vitest tests covering authentication, roles, budgets, expenses, dashboard and concurrency |
| **Documentation** | Test plan, test cases, results, API notes, security notes, known issues, bug reports |

## Features

### Expenses and approvals
- Submit an expense with a category, amount, date, description, and optional notes.
- View expense history, statuses, and scoped records.
- Withdraw eligible pending expenses.
- Allow authorized reviewers to approve or reject submissions.
- Track approved expenses through reimbursement.
- Apply workflow validation, including date and role restrictions.

### Budgets and categories
- Define budgets for categories and periods.
- Compare spent and remaining amounts with utilization indicators.
- Manage expense categories through authorized controls.
- Enforce budget-related business rules and guard against concurrent overspending.

### User roles and dashboards
- **Employee:** personal dashboard, own expenses, and submission workflows.
- **Manager:** expense review, decisions, and budget visibility.
- **Admin:** user administration, category and budget management, and reimbursement actions.
- Responsive desktop and mobile layouts with status-focused visual reporting.

## Workflow

```text
Employee creates expense
          |
          v
     Submitted
          |
          v
Manager reviews + decides
       /      \
      v        v
  Approved   Rejected
      |
      v
Admin marks reimbursed
      |
      v
  Reimbursed
```

Actual permissions and valid transitions are enforced by the server; the diagram is a high-level overview.

## Architecture

```text
React + TypeScript / Vite UI
            |
        HTTP / JSON
            |
Node.js + Express API
  | auth, sessions, RBAC
  | validation, business rules
  | expenses, budgets, categories, dashboard
            |
        PostgreSQL
       /         \
Development DB   Isolated test DB
```

### Project structure

```text
client/                React UI and responsive styling
server/                API, security middleware and tests
server/db/             Database scripts and access layer
server/tests/          Vitest automated test suite
migrations/            Database schema changes
scripts/               Development and tooling scripts
docs/                  API, QA, security and screenshots
  screenshots/         12 original UI captures
  readme-assets/       README banner and showcase collage
.env.example           Non-sensitive environment template
README.md              Project documentation
LICENSE                MIT License
```

## Getting started

### Prerequisites

- Node.js and npm compatible with this repository's `package.json` and lockfile (verified locally with Node.js 22).
- PostgreSQL (verified locally with PostgreSQL 16).
- A PostgreSQL **development database** and a **separate test database** with distinct database credentials.

### 1. Install dependencies

From the project root:

```powershell
npm ci
```

### 2. Configure your local environment

```powershell
Copy-Item .env.example .env
```

Edit **only your local `.env`** with valid connection details and strong, unique credentials:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL development connection URL |
| `TEST_DATABASE_URL` | Separate PostgreSQL test connection URL |
| `SESSION_SECRET` | Strong random session secret |
| `PORT` | API port; local demonstration uses `3003` |
| `APP_ORIGIN` | Application origin used by the backend configuration |
| `NODE_ENV` | Use `development` when developing locally |
| `ADMIN_PASSWORD` | Locally configured seed administrator password |
| `SEED_MANAGER_PASSWORD` | Locally configured seed manager password |
| `SEED_EMPLOYEE1_PASSWORD` | Locally configured first employee password |
| `SEED_EMPLOYEE2_PASSWORD` | Locally configured second employee password |
| `COOKIE_SECURE` | Set appropriately for local HTTP versus HTTPS deployments, as supported by the application |

Use **four distinct seed account passwords of at least 16 characters**. Example values in `.env.example` are **placeholders only**—never use them as real credentials or commit a populated `.env`.

Do not reuse a production database for tests. See [Security notes](docs/security.md).

### 3. Prepare the development database

After creating your local PostgreSQL development database and database user with suitable privileges, apply the project migrations:

```powershell
npm run migrate
```

Optional: populate **development-only demo data** after your local environment is configured:

```powershell
npm run seed
```

> **Safety:** Point `DATABASE_URL` at your intended development database before migrating or seeding. Never run demo seeding against production data.

### 4. Run the application

```powershell
npm run dev
```

Open **http://localhost:5173/** in your browser. The backend uses port `3003` with the local environment shown above. The development launcher supports running both parts together on Windows.

### 5. Try a demo workflow

Sign in with a **locally seeded account**. Credentials are supplied privately through your local environment, not published in this repository. Try submitting an expense as an employee, reviewing it as a manager, then tracking reimbursement as an administrator.

## Quality assurance

The project includes automated tests for authentication, budget rules, expense workflows, dashboards, role authorization, and concurrency.

**Last verified local result:** **37 tests passed across 6 test files** on 5 November 2026. This is a recorded local result, **not** a live CI badge or guarantee about future runs.

| Verification area | Coverage example |
|---|---|
| Authentication | Login, incorrect credentials, sessions and logout |
| Role authorization | Employee ownership boundaries, manager/admin controls |
| Expense lifecycle | Submission, review, approvals and reimbursement |
| Budgets | Spending limits, calculations and validations |
| Concurrency | Competing operations and overspend prevention |
| Dashboard | Role-aware reporting and totals |

Run the project checks:

```powershell
npm run typecheck
npm run build
npm audit --audit-level=moderate
```

### Automated tests

```powershell
npm test
```

> **Important:** Tests are designed to use a separate test database and may reset the **test schema/data**. Verify `TEST_DATABASE_URL` points to a disposable **test-only** database before invoking tests. Do not run tests using development or production credentials.

The test specification and results are documented in [Test plan](docs/test-plan.md), [Test cases](docs/test-cases.md), and [Test results](docs/test-results.md).

## Security notes

- `.env` and other local secret-bearing files are excluded from Git via `.gitignore`.
- `.env.example` documents required variable **names**, without real secrets.
- Secret handling and Git staging were reviewed using **Gitleaks** prior to the initial upload.
- Server-side access checks restrict sensitive operations by role and record ownership.
- Session cookies use the `HttpOnly` attribute; use appropriate HTTPS and cookie settings in any future deployment.
- Separate development and test database connections reduce the risk of test data affecting development records.
- Secret scanning lowers risk but **does not guarantee** an application is free of vulnerabilities.

See [Security documentation](docs/security.md) for the project's detailed security review.

## Documentation

| Resource | Description |
|---|---|
| [API reference](docs/api.md) | Application endpoints and request expectations |
| [Test plan](docs/test-plan.md) | QA scope, approach and objectives |
| [Test cases](docs/test-cases.md) | Functional and security scenarios |
| [Test results](docs/test-results.md) | Recorded QA execution outcomes |
| [Bug reports](docs/bug-reports.md) | Observed defects and reproduction notes |
| [Known issues](docs/known-issues.md) | Known limitations and tracked concerns |
| [Security](docs/security.md) | Security design and verification notes |
| [Screenshot gallery](docs/screenshots/) | Original desktop and mobile captures |

## Limitations and responsible use

This is a **portfolio and local QA demonstration project**. Example expenses, names, and `.local` email addresses are demonstration data. There is no public demo URL included, and this repository is **not** a hosted financial or payment-processing service. Review configuration, infrastructure, tests, and security controls before considering any real deployment.

## License

Released under the [MIT License](LICENSE) where the copyright holder has the rights to license the included source and assets. Third-party dependencies remain subject to their respective licenses.

---

<p align="center"><strong>BudgetBook</strong> · Project 05 · Full-stack development + software quality assurance</p>
