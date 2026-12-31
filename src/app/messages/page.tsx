import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { MessagingInbox } from "@/components/messaging-inbox";

export default async function MessagesPage() {
  const user = await currentUser().catch(() => null);
  if (!user) redirect("/sign-in");
  return <MessagingInbox userId={user.id} userRole={user.role} />;
}
