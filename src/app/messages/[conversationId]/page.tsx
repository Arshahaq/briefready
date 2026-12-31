import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { MessagingInbox } from "@/components/messaging-inbox";
import { isValidSessionId } from "@/lib/session-store";

export default async function ConversationPage({ params }: PageProps<"/messages/[conversationId]">) {
  const { conversationId } = await params;
  if (!isValidSessionId(conversationId)) notFound();
  const user = await currentUser().catch(() => null);
  if (!user) redirect("/sign-in");
  return <MessagingInbox key={conversationId} userId={user.id} userRole={user.role} selectedConversationId={conversationId} />;
}
