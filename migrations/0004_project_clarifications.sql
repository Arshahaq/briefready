CREATE TABLE IF NOT EXISTS project_clarifications (
  project_id uuid NOT NULL REFERENCES marketplace_projects(id) ON DELETE CASCADE,
  item_id text NOT NULL CHECK (length(item_id) BETWEEN 1 AND 100),
  answer text NOT NULL CHECK (length(answer) BETWEEN 1 AND 2000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, item_id)
);
