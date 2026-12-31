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
  for (const path of ["/client", "/freelancer", "/analyze", "/client/projects/new", "/messages"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { name: /sign in to briefready/i })).toBeVisible();
  }
});

test("private conversation routes redirect unauthenticated visitors before rendering a thread", async ({ page }) => {
  await page.goto("/messages/fdc4e79a-2d60-4f82-9338-a5dafbc8b683");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: /sign in to briefready/i })).toBeVisible();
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

test("freelancer project detail renders only the public brief and approved clarifications", async ({ page }) => {
  const projectId = "76bcb687-96e3-4067-b462-3cb4448b97f0";
  const originalRequest = "I want a freelancer to create a web with a cool landing page and a database.";
  await page.route(`**/api/projects/${projectId}`, (route) => route.fulfill({
    json: {
      project: {
        id: projectId,
        viewer: "public",
        title: "Brand collection",
        category: "Web Development",
        approvedBrief: {
          sections: [
            { id: "section-1", title: "Project overview", items: [{ id: "item-1", text: "Build an online shop for shoes and bags." }] },
            { id: "section-2", title: "Confirmed requirements", items: [{ id: "item-2", text: "Include a database." }] },
            { id: "section-3", title: "Deliverables", items: [{ id: "item-3", text: "A mobile-friendly online store." }] },
          ],
          clarifications: [{ id: "clarification-1", topic: "Platform and technology", answer: "Use Next.js with TypeScript and PostgreSQL." }],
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
  await expect(page.getByRole("heading", { name: "Project overview" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Confirmed requirements" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deliverables" })).toBeVisible();
  await expect(page.getByText("Build an online shop for shoes and bags.")).toBeVisible();
  await expect(page.getByText("Include a database.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Client clarifications" })).toBeVisible();
  await expect(page.getByText("Use Next.js with TypeScript and PostgreSQL.")).toBeVisible();
  await expect(page.getByText("Confirmed. Your request says", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Sell shoes and bags", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Summary, check before sending", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Please clarify|To be confirmed|Suggested, needs client approval/)).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(originalRequest);
  await expect(page.locator("body")).not.toContainText("To be confirmed");
  await expect(page.locator("body")).not.toContainText('"quote"');
  await page.screenshot({ path: "test-results/briefready-project-detail.png", fullPage: true });
  await page.setViewportSize({ width: 360, height: 800 });
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client);
  await page.screenshot({ path: "test-results/briefready-project-detail-mobile.png", fullPage: true });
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
