CREATE TABLE IF NOT EXISTS accounts (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('client', 'freelancer')),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS account_sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_sessions_account_id_idx ON account_sessions (account_id);
CREATE INDEX IF NOT EXISTS account_sessions_expires_at_idx ON account_sessions (expires_at);

ALTER TABLE analysis_sessions ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES accounts(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS analysis_sessions_owner_updated_idx ON analysis_sessions (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS freelancer_profiles (
  account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  headline text NOT NULL DEFAULT '' CHECK (length(headline) <= 160),
  bio text NOT NULL DEFAULT '' CHECK (length(bio) <= 3000),
  skills text[] NOT NULL DEFAULT '{}',
  experience_level text NOT NULL DEFAULT 'intermediate' CHECK (experience_level IN ('entry', 'intermediate', 'expert')),
  portfolio_url text,
  available boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS marketplace_projects (
  id uuid PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  analysis_session_id uuid NOT NULL UNIQUE REFERENCES analysis_sessions(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (length(category) BETWEEN 1 AND 80),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  original_request text NOT NULL CHECK (length(original_request) BETWEEN 20 AND 8000),
  approved_brief jsonb NOT NULL,
  budget_min integer CHECK (budget_min IS NULL OR budget_min >= 0),
  budget_max integer CHECK (budget_max IS NULL OR budget_max >= 0),
  timeline text NOT NULL DEFAULT '' CHECK (length(timeline) <= 200),
  work_arrangement text NOT NULL DEFAULT '' CHECK (length(work_arrangement) <= 100),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'in_progress', 'completed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (budget_min IS NULL OR budget_max IS NULL OR budget_max >= budget_min)
);
CREATE INDEX IF NOT EXISTS marketplace_projects_open_idx ON marketplace_projects (category, updated_at DESC) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS marketplace_projects_client_idx ON marketplace_projects (client_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS project_proposals (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES marketplace_projects(id) ON DELETE CASCADE,
  freelancer_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  cover_note text NOT NULL CHECK (length(cover_note) BETWEEN 20 AND 3000),
  proposed_amount integer CHECK (proposed_amount IS NULL OR proposed_amount >= 0),
  delivery_days integer CHECK (delivery_days IS NULL OR delivery_days BETWEEN 1 AND 3650),
  portfolio_url text,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'accepted', 'not_selected', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, freelancer_id)
);
CREATE INDEX IF NOT EXISTS project_proposals_project_idx ON project_proposals (project_id, created_at);
CREATE INDEX IF NOT EXISTS project_proposals_freelancer_idx ON project_proposals (freelancer_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS project_activity (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES marketplace_projects(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('published', 'proposal_accepted', 'status_changed', 'update')),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_activity_project_idx ON project_activity (project_id, created_at);
