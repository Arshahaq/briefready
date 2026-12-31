import { defineConfig, devices } from "@playwright/test";

const env = {
  AI_PROVIDER: "groq",
  DATABASE_URL: "",
  GROQ_BASE_URL: "http://127.0.0.1:4011/openai/v1",
  GROQ_MODEL: "openai/gpt-oss-20b",
  GROQ_TIMEOUT_MS: "3000",
  RATE_LIMIT_PER_MINUTE: "1000",
};

export default defineConfig({
  testDir: "./tests",
  testIgnore: "**/*.integration.spec.ts",
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  // Run `npm run build` first.
  webServer: [
    { command: "node tests/stub-groq.mjs", url: "http://127.0.0.1:4011", reuseExistingServer: false },
    { command: "node tests/stub-gemini.mjs", url: "http://127.0.0.1:4010", reuseExistingServer: false },
    { command: "npx next start -p 3100", url: "http://127.0.0.1:3100", env: { ...env, GROQ_API_KEY: "test-key" }, reuseExistingServer: false },
    // No key: proves the "not set up" path.
    { command: "npx next start -p 3101", url: "http://127.0.0.1:3101", env: { ...env, GROQ_API_KEY: "" }, reuseExistingServer: false },
    // Low limit: proves rate limiting.
    { command: "npx next start -p 3102", url: "http://127.0.0.1:3102", env: { ...env, GROQ_API_KEY: "test-key", RATE_LIMIT_PER_MINUTE: "2" }, reuseExistingServer: false },
    {
      command: "npx next start -p 3103",
      url: "http://127.0.0.1:3103",
      env: { ...env, GROQ_API_KEY: "", GEMINI_API_KEY: "test-key", GEMINI_BASE_URL: "http://127.0.0.1:4010" },
      reuseExistingServer: false,
    },
    {
      command: "npx next start -p 3104",
      url: "http://127.0.0.1:3104",
      env: { ...env, BRIEFREADY_MAINTENANCE_MODE: "1", BRIEFREADY_SMOKE_TEST_TOKEN: "local-smoke-test-token" },
      reuseExistingServer: false,
    },
  ],
});
