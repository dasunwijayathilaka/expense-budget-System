-- Expense & Budget Management — initial schema

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  role          text NOT NULL DEFAULT 'employee' CHECK (role IN ('admin','manager','employee')),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_format CHECK (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  CONSTRAINT users_name_len CHECK (char_length(display_name) BETWEEN 2 AND 120),
  CONSTRAINT users_password_hash_len CHECK (char_length(password_hash) >= 60)
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE expense_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  active      boolean NOT NULL DEFAULT true,
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_categories_name_len CHECK (char_length(name) BETWEEN 2 AND 80)
);
CREATE UNIQUE INDEX expense_categories_name_unique ON expense_categories (lower(name));

-- One budget row per (category, month). Amounts are AUD/any currency units with cents.
CREATE TABLE budgets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES expense_categories(id) ON DELETE CASCADE,
  period      text NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount      numeric(14,2) NOT NULL CHECK (amount >= 0),
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category_id, period)
);

CREATE TABLE expenses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitter_id  uuid NOT NULL REFERENCES users(id),
  category_id   uuid NOT NULL REFERENCES expense_categories(id),
  amount        numeric(14,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
  expense_date  date NOT NULL,
  description   text NOT NULL CHECK (char_length(description) BETWEEN 3 AND 300),
  note          text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'submitted'
                CHECK (status IN ('submitted','approved','rejected','reimbursed')),
  decided_by    uuid REFERENCES users(id),
  decided_at    timestamptz,
  decision_note text NOT NULL DEFAULT '',
  paid_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expenses_date_not_future CHECK (expense_date <= (now() + interval '1 day')::date)
);
CREATE INDEX expenses_submitter_idx ON expenses (submitter_id, created_at DESC);
CREATE INDEX expenses_status_idx ON expenses (status, created_at DESC);
CREATE INDEX expenses_category_idx ON expenses (category_id, expense_date);
-- Approved/reimbursed spend lookups per category/date range (budget checks).
CREATE INDEX expenses_spend_idx ON expenses (category_id, expense_date)
  WHERE status IN ('approved','reimbursed');
