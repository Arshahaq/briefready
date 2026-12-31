import { expect, test } from "@playwright/test";

test("the footer shows the configured provider without a browser API request", async ({ page }) => {
  let providerRequestSeen = false;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/provider") providerRequestSeen = true;
  });

  await page.goto("/");
  await expect(page.locator("footer")).toContainText(/Groq|Google Gemini|selected provider/);
  expect(providerRequestSeen).toBe(false);
});
