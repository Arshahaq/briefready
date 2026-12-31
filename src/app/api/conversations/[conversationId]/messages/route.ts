import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { currentUser } from "@/lib/auth";
import { canAccessConversation, isConversationAccess, messagingFailureCode, sendMessageSchema } from "@/lib/messaging";
import { isValidSessionId } from "@/lib/session-store";

export const runtime = "nodejs";

const PAGE_SIZE = 50;
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, context: RouteContext<"/api/conversations/[conversationId]/messages">) {
  const { conversationId } = await context.params;
  if (!isValidSessionId(conversationId)) return NextResponse.json({ error: "Conversation not found." }, { status: 404, headers: noStore });
  const params = new URL(request.url).searchParams;
  const before = params.get("before");
  const after = params.get("after");
  if ((before && after) || (before && !isValidSessionId(before)) || (after && !isValidSessionId(after))) {
    return NextResponse.json({ error: "That message cursor is not valid." }, { status: 400, headers: noStore });
  }
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to view this conversation." }, { status: 401, headers: noStore });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Messaging is unavailable right now." }, { status: 503, headers: noStore });

  try {
    const sql = neon(url);
    const conversations = await sql`
      SELECT id, client_id AS "clientId", freelancer_id AS "freelancerId"
      FROM project_conversations WHERE id = ${conversationId}::uuid LIMIT 1
    `;
    const conversation = conversations[0];
    if (!isConversationAccess(conversation) || !canAccessConversation(user.id, conversation)) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404, headers: noStore });
    }

    const selectMessages = sql`
      SELECT message.id, message.sender_id AS "senderId", message.body,
        message.created_at AS "createdAt", receipt.delivered_at AS "deliveredAt",
        receipt.read_at AS "readAt",
        CASE WHEN message.sender_id = ${user.id}::uuid THEN
          CASE WHEN receipt.read_at IS NOT NULL THEN 'read'
            WHEN receipt.delivered_at IS NOT NULL THEN 'delivered'
            ELSE 'sent' END
          ELSE NULL
        END AS "deliveryStatus"
      FROM project_messages message
      JOIN project_conversations c ON c.id = message.conversation_id
      LEFT JOIN project_message_receipts receipt ON receipt.message_id = message.id
        AND receipt.recipient_id = CASE WHEN message.sender_id = c.client_id THEN c.freelancer_id ELSE c.client_id END
      WHERE c.id = ${conversationId}::uuid
        AND (c.client_id = ${user.id}::uuid OR c.freelancer_id = ${user.id}::uuid)
        AND (${before}::uuid IS NULL OR (message.created_at, message.id) < (
          SELECT cursor.created_at, cursor.id FROM project_messages cursor
          WHERE cursor.id = ${before}::uuid AND cursor.conversation_id = c.id
        ))
        AND (${after}::uuid IS NULL OR (message.created_at, message.id) > (
          SELECT cursor.created_at, cursor.id FROM project_messages cursor
          WHERE cursor.id = ${after}::uuid AND cursor.conversation_id = c.id
        ))
      ORDER BY
        CASE WHEN ${after}::uuid IS NOT NULL THEN message.created_at END ASC,
        CASE WHEN ${after}::uuid IS NOT NULL THEN message.id END ASC,
        CASE WHEN ${after}::uuid IS NULL THEN message.created_at END DESC,
        CASE WHEN ${after}::uuid IS NULL THEN message.id END DESC
      LIMIT ${PAGE_SIZE}
    `;
    const rows = await selectMessages;
    if (!after) rows.reverse();
    return NextResponse.json({ messages: rows, pageSize: PAGE_SIZE }, { headers: noStore });
  } catch (error) {
    console.error("conversation messages failed", { code: messagingFailureCode(error) });
    return NextResponse.json({ error: "Messages could not be loaded." }, { status: 503, headers: noStore });
  }
}

export async function POST(request: Request, context: RouteContext<"/api/conversations/[conversationId]/messages">) {
  const { conversationId } = await context.params;
  if (!isValidSessionId(conversationId)) return NextResponse.json({ error: "Conversation not found." }, { status: 404, headers: noStore });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to send a message." }, { status: 401, headers: noStore });

  if (Number(request.headers.get("content-length")) > 16_000) {
    return NextResponse.json({ error: "That message is too large." }, { status: 413, headers: noStore });
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 16_000) return NextResponse.json({ error: "That message is too large." }, { status: 413, headers: noStore });
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Enter a valid message." }, { status: 400, headers: noStore });
  }
  const parsed = sendMessageSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check your message." }, { status: 400, headers: noStore });
  const url = process.env.DATABASE_URL;
  if (!url) return NextResponse.json({ error: "Messaging is unavailable right now." }, { status: 503, headers: noStore });

  try {
    const sql = neon(url);
    const conversations = await sql`
      SELECT id, client_id AS "clientId", freelancer_id AS "freelancerId"
      FROM project_conversations WHERE id = ${conversationId}::uuid LIMIT 1
    `;
    const conversation = conversations[0];
    if (!isConversationAccess(conversation) || !canAccessConversation(user.id, conversation)) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404, headers: noStore });
    }

    const rows = await sql`
      WITH inserted AS (
        INSERT INTO project_messages (id, conversation_id, sender_id, body)
        SELECT ${parsed.data.id}::uuid, c.id, ${user.id}::uuid, ${parsed.data.body}
        FROM project_conversations c
        WHERE c.id = ${conversationId}::uuid
          AND (c.client_id = ${user.id}::uuid OR c.freelancer_id = ${user.id}::uuid)
        ON CONFLICT (id) DO UPDATE SET body = project_messages.body
          WHERE project_messages.conversation_id = EXCLUDED.conversation_id
            AND project_messages.sender_id = EXCLUDED.sender_id
            AND project_messages.body = EXCLUDED.body
        RETURNING id, conversation_id, sender_id, body, created_at
      ), receipt AS (
        INSERT INTO project_message_receipts (message_id, recipient_id)
        SELECT inserted.id,
          CASE WHEN inserted.sender_id = c.client_id THEN c.freelancer_id ELSE c.client_id END
        FROM inserted JOIN project_conversations c ON c.id = inserted.conversation_id
        ON CONFLICT (message_id) DO NOTHING
      ), touched AS (
        UPDATE project_conversations c
        SET last_message_at = GREATEST(COALESCE(c.last_message_at, inserted.created_at), inserted.created_at)
        FROM inserted
        WHERE c.id = inserted.conversation_id
      )
      SELECT id, body, created_at AS "createdAt", 'sent' AS status
      FROM inserted
    `;
    if (!rows[0]) return NextResponse.json({ error: "That message could not be saved. Refresh and try again." }, { status: 409, headers: noStore });
    return NextResponse.json({ message: rows[0] }, { status: 201, headers: noStore });
  } catch (error) {
    console.error("message send failed", { code: messagingFailureCode(error) });
    return NextResponse.json({ error: "Your message could not be sent. Please try again." }, { status: 503, headers: noStore });
  }
}
