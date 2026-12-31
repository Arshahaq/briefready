import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { neon } from "@neondatabase/serverless";
import { messagingFailureCode } from "@/lib/messaging";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET() {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to view your messages." }, { status: 401, headers: noStore });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Messaging is unavailable right now." }, { status: 503, headers: noStore });

  try {
    const conversations = await neon(url)`
      SELECT c.id, c.project_id AS "projectId", c.accepted_proposal_id AS "acceptedProposalId",
        p.title AS "projectTitle", p.category,
        CASE WHEN c.client_id = ${user.id}::uuid THEN freelancer.display_name ELSE client.display_name END AS "otherName",
        latest.id AS "lastMessageId", latest.sender_id AS "lastMessageSenderId",
        latest.body AS "lastMessageBody", latest.created_at AS "lastMessageAt",
        (
          SELECT count(*)::int
          FROM project_message_receipts receipt
          JOIN project_messages message ON message.id = receipt.message_id
          WHERE receipt.recipient_id = ${user.id}::uuid
            AND receipt.read_at IS NULL
            AND message.conversation_id = c.id
        ) AS "unreadCount"
      FROM project_conversations c
      JOIN marketplace_projects p ON p.id = c.project_id
      JOIN accounts client ON client.id = c.client_id
      JOIN accounts freelancer ON freelancer.id = c.freelancer_id
      LEFT JOIN LATERAL (
        SELECT message.id, message.sender_id, message.body, message.created_at
        FROM project_messages message
        WHERE message.conversation_id = c.id
        ORDER BY message.created_at DESC, message.id DESC
        LIMIT 1
      ) latest ON true
      WHERE c.client_id = ${user.id}::uuid OR c.freelancer_id = ${user.id}::uuid
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC
      LIMIT 100
    `;
    return NextResponse.json({ conversations }, { headers: noStore });
  } catch (error) {
    console.error("conversation list failed", { code: messagingFailureCode(error) });
    return NextResponse.json({ error: "Your conversations could not be loaded." }, { status: 503, headers: noStore });
  }
}
