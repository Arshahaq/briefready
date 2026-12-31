ALTER TABLE marketplace_projects
  ADD CONSTRAINT marketplace_projects_messaging_identity_unique UNIQUE (id, client_id);
ALTER TABLE project_proposals
  ADD CONSTRAINT project_proposals_messaging_identity_unique UNIQUE (id, project_id, freelancer_id);

CREATE TABLE IF NOT EXISTS project_conversations (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL UNIQUE,
  accepted_proposal_id uuid NOT NULL UNIQUE,
  client_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  freelancer_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  CHECK (client_id <> freelancer_id),
  FOREIGN KEY (project_id, client_id)
    REFERENCES marketplace_projects(id, client_id) ON DELETE CASCADE,
  FOREIGN KEY (accepted_proposal_id, project_id, freelancer_id)
    REFERENCES project_proposals(id, project_id, freelancer_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS project_conversations_client_idx
  ON project_conversations (client_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS project_conversations_freelancer_idx
  ON project_conversations (freelancer_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS project_messages (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES project_conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_messages_conversation_created_idx
  ON project_messages (conversation_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS project_message_receipts (
  message_id uuid PRIMARY KEY REFERENCES project_messages(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  delivered_at timestamptz,
  read_at timestamptz,
  CHECK (read_at IS NULL OR delivered_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS project_message_receipts_unread_idx
  ON project_message_receipts (recipient_id, read_at);

INSERT INTO project_conversations (
  id, project_id, accepted_proposal_id, client_id, freelancer_id, created_at
)
SELECT
  gen_random_uuid(), p.id, pr.id, p.client_id, pr.freelancer_id, pr.updated_at
FROM marketplace_projects p
JOIN project_proposals pr ON pr.project_id = p.id
WHERE pr.status = 'accepted'
  AND p.client_id <> pr.freelancer_id
ON CONFLICT DO NOTHING;
