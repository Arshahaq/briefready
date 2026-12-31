import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { currentUser } from "@/lib/auth";
import { canAccessConversation, isConversationAccess, messagingFailureCode, receiptUpdateSchema } from "@/lib/messaging";
import { isValidSessionId } from "@/lib/session-store";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };

export async function POST(request: Request, context: RouteContext<"/api/conversations/[conversationId]/receipts">) {
  const { conversationId } = await context.params;
  if (!isValidSessionId(conversationId)) return NextResponse.json({ error: "Conversation not found." }, { status: 404, headers: noStore });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in to update message receipts." }, { status: 401, headers: noStore });

  let body: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 12_000) return NextResponse.json({ error: "That receipt update is too large." }, { status: 413, headers: noStore });
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Enter valid receipt details." }, { status: 400, headers: noStore });
  }
  const parsed = receiptUpdateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the receipt details." }, { status: 400, headers: noStore });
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

    const updated = await sql`
      UPDATE project_message_receipts receipt
      SET delivered_at = COALESCE(receipt.delivered_at, now()),
        read_at = CASE WHEN ${parsed.data.status} = 'read'
          THEN COALESCE(receipt.read_at, now()) ELSE receipt.read_at END
      FROM project_messages message
      WHERE receipt.message_id = message.id
        AND message.conversation_id = ${conversationId}::uuid
        AND receipt.recipient_id = ${user.id}::uuid
        AND receipt.message_id = ANY(${parsed.data.messageIds}::uuid[])
      RETURNING receipt.message_id AS "messageId", receipt.delivered_at AS "deliveredAt", receipt.read_at AS "readAt"
    `;
    return NextResponse.json({ receipts: updated }, { headers: noStore });
  } catch (error) {
    console.error("message receipt update failed", { code: messagingFailureCode(error) });
    return NextResponse.json({ error: "Message receipts could not be updated." }, { status: 503, headers: noStore });
  }
}
