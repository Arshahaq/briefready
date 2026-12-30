CREATE TABLE IF NOT EXISTS analysis_sessions (
  id uuid PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('groq', 'gemini')),
  original_request text NOT NULL,
  working_request text NOT NULL,
  analysis jsonb NOT NULL,
  changes jsonb NOT NULL DEFAULT '[]'::jsonb,
  change_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  drafts jsonb NOT NULL DEFAULT '{}'::jsonb,
  brief jsonb,
  working_revision integer NOT NULL DEFAULT 0 CHECK (working_revision >= 0),
  brief_revision integer CHECK (brief_revision >= 0),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS analysis_sessions_updated_at_idx ON analysis_sessions (updated_at DESC);
