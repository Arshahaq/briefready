import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("public landing page explains both role journeys and links to real routes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /turn a rough request into work everyone understands/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Post a project", exact: true }).first()).toHaveAttribute("href", "/sign-up?role=client");
  await expect(page.getByRole("link", { name: "Find work", exact: true }).first()).toHaveAttribute("href", "/projects");
  await expect(page.getByRole("heading", { name: "For clients" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "For freelancers" })).toBeVisible();
  await expect(page.getByText("AI suggestions are never applied without your approval.")).toBeVisible();
  await expect(page.getByText(/sample project preview/i)).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/\b\d{2,} freelancers online\b/i);
  await page.screenshot({ path: "test-results/briefready-home-desktop.png", fullPage: true });
});

test("sign-up offers role selection and role-specific entry paths", async ({ page }) => {
  await page.goto("/sign-up?role=freelancer");
  await expect(page.getByRole("heading", { name: /start with the right role/i })).toBeVisible();
  await expect(page.getByRole("radio", { name: /find work/i })).toBeChecked();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveAttribute("minlength", "10");
  await expect(page.getByRole("button", { name: "Create account" })).toBeEnabled();
});

test("sign-in shows validation feedback and safe server errors while retaining values", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("client@example.test");
  await page.getByLabel("Password").fill("this-password-is-valid-length");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Sign in is unavailable");
  await expect(page.getByLabel("Email")).toHaveValue("client@example.test");
  await expect(page.getByLabel("Password")).toHaveValue("this-password-is-valid-length");
});

test("client and freelancer dashboards redirect unauthenticated visitors to sign in", async ({ page }) => {
  for (const path of ["/client", "/freelancer", "/analyze", "/client/projects/new"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { name: /sign in to briefready/i })).toBeVisible();
  }
});

test("project discovery is public, filter controls work, and unavailable data is explained", async ({ page }) => {
  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: /find work with a clearer scope/i })).toBeVisible();
  await expect(page.getByLabel("Search projects")).toBeVisible();
  await expect(page.getByLabel("Category")).toBeVisible();
  await expect(page.locator("p[role=alert]")).toContainText("Project discovery is unavailable");
  await page.screenshot({ path: "test-results/briefready-projects-desktop.png", fullPage: true });
  await page.getByLabel("Search projects").fill("branding");
  await expect(page.getByLabel("Search projects")).toHaveValue("branding");
});

test("published project brief renders its sections and item text instead of object data", async ({ page }) => {
  const projectId = "76bcb687-96e3-4067-b462-3cb4448b97f0";
  await page.route(`**/api/projects/${projectId}`, (route) => route.fulfill({
    json: {
      project: {
        id: projectId,
        clientId: "client-id",
        title: "Brand collection",
        category: "Web Development",
        originalRequest: "Build a shop",
        approvedBrief: {
          title: "Brand Website",
          sections: [{
            id: "overview",
            title: "Project Overview",
            items: [{ id: "overview-1", text: "Build an online shop for shoes and bags.", status: "confirmed", quote: "Sell shoes and bags" }],
          }],
        },
        budgetMin: null,
        budgetMax: null,
        timeline: "",
        workArrangement: "",
        status: "published",
        clientName: "Client",
        availableFreelancers: 0,
        myProposal: null,
      },
      proposals: [],
      activity: [],
    },
  }));
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole("heading", { name: "Project Overview" })).toBeVisible();
  await expect(page.getByText("Build an online shop for shoes and bags.")).toBeVisible();
  await expect(page.getByText("Confirmed")).toBeVisible();
  await expect(page.locator("body")).not.toContainText('{"id":"overview"');
});

test("public landing page has no critical axe violations", async ({ page }) => {
  await page.goto("/");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
});

test("public entry points and navigation work at a narrow mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Post a project", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Find work", exact: true }).first()).toBeVisible();
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client);
  await page.screenshot({ path: "test-results/briefready-home-mobile.png", fullPage: true });
  await page.getByRole("link", { name: "Find work", exact: true }).first().click();
  await expect(page).toHaveURL(/\/projects$/);
});
