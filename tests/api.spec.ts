import { expect, test } from "@playwright/test";

const post = (data: unknown) => ({ data, headers: { "Content-Type": "application/json" } });

test("analysis creation requires an authenticated client before provider or storage access", async ({ request }) => {
  const response = await request.post("/api/analyze", post({ request: "A sufficiently detailed project request for analysis." }));
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe("authentication_required");
});

test("sign-up validates account fields and reports missing server storage safely", async ({ request }) => {
  const invalid = await request.post("/api/auth/sign-up", post({ email: "bad", password: "short", role: "admin", displayName: "" }));
  expect(invalid.status()).toBe(400);
  const valid = await request.post("/api/auth/sign-up", post({ email: "client@example.test", password: "a-long-test-password", role: "client", displayName: "Test Client" }));
  expect(valid.status()).toBe(503);
  expect((await valid.json()).error).toContain("Account creation is unavailable");
});

test("sign-in and sign-out return safe storage failures without leaking internals", async ({ request }) => {
  const invalid = await request.post("/api/auth/sign-in", post({ email: "bad", password: "" }));
  expect(invalid.status()).toBe(400);
  const login = await request.post("/api/auth/sign-in", post({ email: "missing@example.test", password: "a-long-test-password" }));
  expect(login.status()).toBe(503);
  expect((await login.text()).toLowerCase()).not.toContain("postgres");
  const logout = await request.post("/api/auth/sign-out");
  expect(logout.status()).toBe(200);
});

test("session reads, edits, and deletion require authentication", async ({ request }) => {
  const id = "c2fd3ec8-f3d2-48a2-bcbb-e182df202205";
  expect((await request.get(`/api/sessions/${id}`)).status()).toBe(401);
  expect((await request.patch(`/api/sessions/${id}`, post({ operation: "remove", sourceSection: "missing", itemId: "x" }))).status()).toBe(401);
  expect((await request.delete(`/api/sessions/${id}`)).status()).toBe(401);
});

test("profile and proposal mutations require a signed-in account", async ({ request }) => {
  expect((await request.get("/api/profile")).status()).toBe(401);
  expect((await request.put("/api/profile", post({}))).status()).toBe(401);
  expect((await request.post("/api/projects/c2fd3ec8-f3d2-48a2-bcbb-e182df202205/proposals", post({}))).status()).toBe(401);
  expect((await request.post("/api/projects/c2fd3ec8-f3d2-48a2-bcbb-e182df202205/clarifications", post({ itemId: "open-1", answer: "A clear answer." }))).status()).toBe(401);
  expect((await request.post("/api/proposals/c2fd3ec8-f3d2-48a2-bcbb-e182df202205/accept")).status()).toBe(401);
});

test("provider disclosure returns the selected provider name only", async ({ request }) => {
  const response = await request.get("/api/provider");
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(body.provider).toBe("groq");
  expect(JSON.stringify(body)).not.toMatch(/key|secret|token|url/i);
});

test("invalid project identifiers are rejected without database access", async ({ request }) => {
  const response = await request.get("/api/projects/not-a-uuid");
  expect(response.status()).toBe(404);
});

test("conversation APIs require authentication before reading or writing messages", async ({ request }) => {
  const conversationId = "c2fd3ec8-f3d2-48a2-bcbb-e182df202205";
  const messageId = "fdc4e79a-2d60-4f82-9338-a5dafbc8b683";
  expect((await request.get("/api/conversations")).status()).toBe(401);
  expect((await request.get(`/api/conversations/${conversationId}/messages`)).status()).toBe(401);
  expect((await request.post(`/api/conversations/${conversationId}/messages`, post({ id: messageId, body: "Hello from an unauthenticated visitor." }))).status()).toBe(401);
  expect((await request.post(`/api/conversations/${conversationId}/receipts`, post({ status: "read", messageIds: [messageId] }))).status()).toBe(401);
});

test("invalid conversation and message cursors are rejected before database access", async ({ request }) => {
  expect((await request.get("/api/conversations/not-a-uuid/messages")).status()).toBe(404);
  const conversationId = "c2fd3ec8-f3d2-48a2-bcbb-e182df202205";
  expect((await request.get(`/api/conversations/${conversationId}/messages?before=invalid`)).status()).toBe(400);
});
