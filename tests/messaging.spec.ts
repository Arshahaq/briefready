import { expect, test } from "@playwright/test";
import {
  canAccessConversation,
  isConversationAccess,
  messagingFailureCode,
  messageDeliveryStatus,
  receiptUpdateSchema,
  shouldPollMessages,
  sendMessageSchema,
} from "../src/lib/messaging";

const participants = { clientId: "client-1", freelancerId: "freelancer-1" };

test("initial conversation messages load in a hidden tab while background polling is skipped", () => {
  expect(shouldPollMessages({ isInFlight: false, isHidden: true, isInitialLoad: true })).toBe(true);
  expect(shouldPollMessages({ isInFlight: false, isHidden: true, isInitialLoad: false })).toBe(false);
  expect(shouldPollMessages({ isInFlight: false, isHidden: false, isInitialLoad: false })).toBe(true);
  expect(shouldPollMessages({ isInFlight: true, isHidden: false, isInitialLoad: true })).toBe(false);
});

test("only the project client and accepted freelancer can access a conversation", () => {
  expect(canAccessConversation("client-1", participants)).toBe(true);
  expect(canAccessConversation("freelancer-1", participants)).toBe(true);
  expect(canAccessConversation("another-freelancer", participants)).toBe(false);
  expect(canAccessConversation("unrelated-client", participants)).toBe(false);
  expect(isConversationAccess(participants)).toBe(true);
  expect(isConversationAccess({ clientId: "client-1" })).toBe(false);
});

test("message input is trimmed, bounded, and rejects unexpected fields", () => {
  const id = "11b9f299-2077-4440-a9ef-5d4918a0d71e";
  expect(sendMessageSchema.parse({ id, body: "  Hello there  " }).body).toBe("Hello there");
  expect(sendMessageSchema.safeParse({ id, body: "  " }).success).toBe(false);
  expect(sendMessageSchema.safeParse({ id, body: "x".repeat(4001) }).success).toBe(false);
  expect(sendMessageSchema.safeParse({ id, body: "Hello", senderId: "spoofed-user" }).success).toBe(false);
});

test("receipt batches are non-empty, bounded, and contain UUIDs", () => {
  const messageId = "11b9f299-2077-4440-a9ef-5d4918a0d71e";
  expect(receiptUpdateSchema.safeParse({ status: "read", messageIds: [messageId] }).success).toBe(true);
  expect(receiptUpdateSchema.safeParse({ status: "read", messageIds: [] }).success).toBe(false);
  expect(receiptUpdateSchema.safeParse({ status: "sent", messageIds: [messageId] }).success).toBe(false);
  expect(receiptUpdateSchema.safeParse({ status: "delivered", messageIds: ["not-a-uuid"] }).success).toBe(false);
});

test("sender state distinguishes sent, delivered, and read while hiding recipient state", () => {
  expect(messageDeliveryStatus({ senderId: "client-1", deliveredAt: null, readAt: null }, "client-1")).toBe("sent");
  expect(messageDeliveryStatus({ senderId: "client-1", deliveredAt: "2026-12-31T12:00:00Z", readAt: null }, "client-1")).toBe("delivered");
  expect(messageDeliveryStatus({ senderId: "client-1", deliveredAt: "2026-12-31T12:00:00Z", readAt: "2026-12-31T12:01:00Z" }, "client-1")).toBe("read");
  expect(messageDeliveryStatus({ senderId: "client-1", deliveredAt: null, readAt: null }, "freelancer-1")).toBeNull();
});

test("database failure logging exposes only a safe error code", () => {
  expect(messagingFailureCode({ code: "42P01", message: "relation does not exist" })).toBe("42P01");
  expect(messagingFailureCode({ code: "password=secret" })).toBe("UNKNOWN");
  expect(messagingFailureCode(new Error("network failure"))).toBe("UNKNOWN");
});
