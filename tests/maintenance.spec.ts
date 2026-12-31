import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://127.0.0.1:3104" });

const maintenanceText = "temporarily read-only";
const token = "local-smoke-test-token";
const id = "c2fd3ec8-f3d2-48a2-bcbb-e182df202205";

test("read-only pages remain available and clearly announce the write freeze", async ({ page, request }) => {
  const pageResponse = await page.goto("/");
  expect(pageResponse?.status()).toBe(200);
  await expect(page.getByRole("status")).toContainText(maintenanceText);

  const providerResponse = await request.get("/api/provider");
  expect(providerResponse.status()).toBe(200);
});

test("the freeze blocks every application mutation route before it reaches a handler", async ({ request }) => {
  const mutations: Array<{ method: string; path: string; data?: Record<string, unknown> }> = [
    { method: "POST", path: "/api/auth/sign-up", data: {} },
    { method: "POST", path: "/api/auth/sign-in", data: {} },
    { method: "POST", path: "/api/auth/sign-out" },
    { method: "POST", path: "/api/analyze", data: {} },
    { method: "POST", path: "/api/projects", data: {} },
    { method: "PUT", path: "/api/profile", data: {} },
    { method: "PATCH", path: `/api/sessions/${id}`, data: {} },
    { method: "DELETE", path: `/api/sessions/${id}` },
    { method: "POST", path: `/api/projects/${id}/proposals`, data: {} },
    { method: "POST", path: `/api/projects/${id}/activity`, data: {} },
    { method: "POST", path: `/api/projects/${id}/clarifications`, data: {} },
    { method: "DELETE", path: `/api/proposals/${id}` },
    { method: "POST", path: `/api/proposals/${id}/accept` },
    { method: "POST", path: "/api/conversations", data: {} },
    { method: "POST", path: `/api/conversations/${id}/messages`, data: {} },
    { method: "POST", path: `/api/conversations/${id}/receipts`, data: {} },
    { method: "POST", path: "/client", data: {} },
  ];

  for (const mutation of mutations) {
    const response = await request.fetch(mutation.path, {
      method: mutation.method,
      data: mutation.data,
    });
    expect(response.status(), `${mutation.method} ${mutation.path}`).toBe(503);
    expect(response.headers()["x-briefready-maintenance"]).toBe("true");
    expect(await response.text()).toContain(maintenanceText);
  }
});

test("only the secret smoke-test header can bypass the freeze for API writes", async ({ request }) => {
  const blocked = await request.post("/api/auth/sign-up", { data: {} });
  expect(blocked.status()).toBe(503);

  const wrongToken = await request.post("/api/auth/sign-up", {
    headers: { "x-briefready-smoke-test-token": "wrong-token" },
    data: {},
  });
  expect(wrongToken.status()).toBe(503);

  const smokeRequest = await request.post("/api/auth/sign-up", {
    headers: { "x-briefready-smoke-test-token": token },
    data: {},
  });
  expect(smokeRequest.status()).toBe(400);
  expect(smokeRequest.headers()["x-briefready-maintenance"]).toBeUndefined();
});
