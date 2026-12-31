import { neon } from "@neondatabase/serverless";
import { expect, test } from "@playwright/test";
import integrationTarget from "../scripts/integration-target.json" with { type: "json" };
import { randomUUID } from "node:crypto";

const connectionString = process.env.DATABASE_URL_TEST;
if (!connectionString) throw new Error("DATABASE_URL_TEST is required for PostgreSQL integration tests.");
const parsedUrl = new URL(connectionString);
const databaseName = decodeURIComponent(parsedUrl.pathname.slice(1));
if (
  parsedUrl.hostname !== integrationTarget.endpointHost ||
  parsedUrl.hostname === integrationTarget.productionEndpointHost ||
  parsedUrl.hostname.toLowerCase().includes("-pooler.") ||
  databaseName !== integrationTarget.databaseName ||
  integrationTarget.branchId === integrationTarget.productionBranchId
) {
  throw new Error("Messaging integration tests refused to connect outside the isolated Neon test branch.");
}

const db = neon(connectionString);

test("proposal award creates one private conversation and message receipts advance safely", async () => {
  const clientId = randomUUID();
  const freelancerId = randomUUID();
  const otherFreelancerId = randomUUID();
  const outsiderId = randomUUID();
  const sessionId = randomUUID();
  const projectId = randomUUID();
  const proposalId = randomUUID();
  const competingProposalId = randomUUID();
  const messageId = randomUUID();
  const conversationId = randomUUID();

  try {
    await db.query(
      "INSERT INTO accounts (id, email, password_hash, role, display_name) VALUES ($1, $2, 'integration-test', 'client', 'Messaging client'), ($3, $4, 'integration-test', 'freelancer', 'Accepted freelancer'), ($5, $6, 'integration-test', 'freelancer', 'Other freelancer'), ($7, $8, 'integration-test', 'client', 'Unrelated client')",
      [
        clientId, `${clientId}@messaging.test`,
        freelancerId, `${freelancerId}@messaging.test`,
        otherFreelancerId, `${otherFreelancerId}@messaging.test`,
        outsiderId, `${outsiderId}@messaging.test`,
      ],
    );
    await db.query(
      "INSERT INTO analysis_sessions (id, provider, original_request, working_request, analysis, owner_id) VALUES ($1, 'groq', 'A sufficiently long integration test project request.', 'A sufficiently long integration test project request.', '{}'::jsonb, $2)",
      [sessionId, clientId],
    );
    await db.query(
      "INSERT INTO marketplace_projects (id, client_id, analysis_session_id, category, title, original_request, approved_brief, status) VALUES ($1, $2, $3, 'Web Development', 'Messaging integration project', 'A sufficiently long integration test project request.', '{\"title\":\"Test brief\",\"sections\":[]}'::jsonb, 'published')",
      [projectId, clientId, sessionId],
    );
    await db.query(
      "INSERT INTO project_proposals (id, project_id, freelancer_id, cover_note) VALUES ($1, $2, $3, 'A proposal with enough text for this integration test.'), ($4, $2, $5, 'A second proposal with enough text for this integration test.')",
      [proposalId, projectId, freelancerId, competingProposalId, otherFreelancerId],
    );

    const awarded = await db`
      WITH awarded AS (
        UPDATE marketplace_projects p SET status = 'in_progress', updated_at = now()
        WHERE p.id = (
          SELECT proposal.project_id FROM project_proposals proposal
          WHERE proposal.id = ${proposalId}::uuid AND proposal.status = 'submitted'
          ) AND p.client_id = ${clientId}::uuid AND p.status = 'published'
            AND NOT EXISTS (SELECT 1 FROM project_conversations existing WHERE existing.project_id = p.id)
        RETURNING p.id
      ), accepted AS (
        UPDATE project_proposals proposal SET status = 'accepted', updated_at = now()
        FROM awarded
        WHERE proposal.id = ${proposalId}::uuid
          AND proposal.project_id = awarded.id
          AND proposal.status = 'submitted'
        RETURNING proposal.id, proposal.project_id, proposal.freelancer_id
      ), conversation AS (
        INSERT INTO project_conversations (id, project_id, accepted_proposal_id, client_id, freelancer_id)
        SELECT ${conversationId}::uuid, project.id, accepted.id, project.client_id, accepted.freelancer_id
        FROM accepted
        JOIN marketplace_projects project ON project.id = accepted.project_id
        ON CONFLICT (project_id) DO UPDATE
          SET accepted_proposal_id = EXCLUDED.accepted_proposal_id
          WHERE project_conversations.accepted_proposal_id = EXCLUDED.accepted_proposal_id
        RETURNING id, project_id, accepted_proposal_id, client_id, freelancer_id
      ), closed AS (
        UPDATE project_proposals proposal SET status = 'not_selected', updated_at = now()
        FROM accepted
        WHERE proposal.project_id = accepted.project_id
          AND proposal.id <> ${proposalId}::uuid
          AND proposal.status = 'submitted'
      )
      SELECT id AS "conversationId", project_id AS "projectId",
        accepted_proposal_id AS "acceptedProposalId", client_id AS "clientId",
        freelancer_id AS "freelancerId"
      FROM conversation
    `;
    expect(awarded).toEqual([{
      conversationId,
      projectId,
      acceptedProposalId: proposalId,
      clientId,
      freelancerId,
    }]);

    const states = await db`
      SELECT p.status AS "projectStatus", accepted.status AS "acceptedStatus",
        competing.status AS "competingStatus",
        (SELECT count(*)::int FROM project_conversations c WHERE c.project_id = p.id) AS "conversationCount"
      FROM marketplace_projects p
      JOIN project_proposals accepted ON accepted.id = ${proposalId}::uuid
      JOIN project_proposals competing ON competing.id = ${competingProposalId}::uuid
      WHERE p.id = ${projectId}::uuid
    `;
    expect(states[0]).toEqual({
      projectStatus: "in_progress",
      acceptedStatus: "accepted",
      competingStatus: "not_selected",
      conversationCount: 1,
    });

    const access = await db`
      SELECT id FROM project_conversations
      WHERE id = ${conversationId}::uuid
        AND (client_id = ${freelancerId}::uuid OR freelancer_id = ${freelancerId}::uuid)
    `;
    const denied = await db`
      SELECT id FROM project_conversations
      WHERE id = ${conversationId}::uuid
        AND (client_id = ${outsiderId}::uuid OR freelancer_id = ${outsiderId}::uuid)
    `;
    expect(access).toHaveLength(1);
    expect(denied).toHaveLength(0);

    await db`
      WITH inserted AS (
        INSERT INTO project_messages (id, conversation_id, sender_id, body)
        VALUES (${messageId}::uuid, ${conversationId}::uuid, ${clientId}::uuid, 'A private project message.')
        RETURNING id
      )
      INSERT INTO project_message_receipts (message_id, recipient_id)
      SELECT id, ${freelancerId}::uuid FROM inserted
    `;
    const outsiderReceipt = await db`
      UPDATE project_message_receipts SET delivered_at = now()
      WHERE message_id = ${messageId}::uuid AND recipient_id = ${outsiderId}::uuid
      RETURNING message_id
    `;
    expect(outsiderReceipt).toHaveLength(0);

    await db`
      UPDATE project_message_receipts SET delivered_at = COALESCE(delivered_at, now())
      WHERE message_id = ${messageId}::uuid AND recipient_id = ${freelancerId}::uuid
    `;
    const delivered = await db`SELECT delivered_at, read_at FROM project_message_receipts WHERE message_id = ${messageId}::uuid`;
    expect(delivered[0].delivered_at).toBeTruthy();
    expect(delivered[0].read_at).toBeNull();

    await db`
      UPDATE project_message_receipts
      SET delivered_at = COALESCE(delivered_at, now()), read_at = COALESCE(read_at, now())
      WHERE message_id = ${messageId}::uuid AND recipient_id = ${freelancerId}::uuid
    `;
    const read = await db`SELECT delivered_at, read_at FROM project_message_receipts WHERE message_id = ${messageId}::uuid`;
    expect(read[0].delivered_at).toBeTruthy();
    expect(read[0].read_at).toBeTruthy();
  } finally {
    await db`DELETE FROM marketplace_projects WHERE id = ${projectId}::uuid`;
    await db`DELETE FROM analysis_sessions WHERE id = ${sessionId}::uuid`;
    await db`DELETE FROM accounts WHERE id = ANY(${[clientId, freelancerId, otherFreelancerId, outsiderId]}::uuid[])`;
  }
});
