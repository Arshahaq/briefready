import { z } from "zod";

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_RECEIPT_BATCH = 100;

export function shouldPollMessages(options: { isInFlight: boolean; isHidden: boolean; isInitialLoad: boolean }): boolean {
  return !options.isInFlight && (!options.isHidden || options.isInitialLoad);
}

export const sendMessageSchema = z.object({
  id: z.string().uuid(),
  body: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
}).strict();

export const receiptUpdateSchema = z.object({
  status: z.enum(["delivered", "read"]),
  messageIds: z.array(z.string().uuid()).min(1).max(MAX_RECEIPT_BATCH),
}).strict();

export function messagingFailureCode(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Za-z0-9_-]{1,32}$/.test(error.code)
  ) {
    return error.code;
  }
  return "UNKNOWN";
}

export type ConversationAccess = {
  clientId: string;
  freelancerId: string;
};

export function isConversationAccess(value: unknown): value is ConversationAccess {
  return typeof value === "object" &&
    value !== null &&
    "clientId" in value &&
    typeof value.clientId === "string" &&
    "freelancerId" in value &&
    typeof value.freelancerId === "string";
}

export function canAccessConversation(userId: string, conversation: ConversationAccess): boolean {
  return userId === conversation.clientId || userId === conversation.freelancerId;
}

export type MessageReceiptState = {
  senderId: string;
  deliveredAt: string | null;
  readAt: string | null;
};

export function messageDeliveryStatus(message: MessageReceiptState, viewerId: string): "sent" | "delivered" | "read" | null {
  if (message.senderId !== viewerId) return null;
  if (message.readAt) return "read";
  if (message.deliveredAt) return "delivered";
  return "sent";
}
