import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { neonConfig } from "@neondatabase/serverless";
import WebSocket from "ws";
import { runMigrations } from "./migrate.mjs";

const targetPath = fileURLToPath(new URL("./integration-target.json", import.meta.url));
const target = JSON.parse(await readFile(targetPath, "utf8"));
const connectionString = process.env.DATABASE_URL_TEST;

function assertIsolatedTarget(value) {
  if (!value) throw new Error("DATABASE_URL_TEST is missing. Configure it in .env.test.local.");
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DATABASE_URL_TEST is not a valid PostgreSQL URL.");
  }
  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== target.endpointHost ||
    url.hostname === target.productionEndpointHost ||
    url.hostname.toLowerCase().includes("-pooler.") ||
    databaseName !== target.databaseName ||
    target.branchId === target.productionBranchId
  ) {
    throw new Error("DATABASE_URL_TEST does not match the pinned isolated Neon test branch and database.");
  }
  return value;
}

let testUrl;
try {
  testUrl = assertIsolatedTarget(connectionString);
} catch (error) {
  console.error(error instanceof Error ? error.message : "The integration target could not be verified.");
  process.exit(1);
}

neonConfig.webSocketConstructor = WebSocket;
try {
  const applied = await runMigrations({
    connectionString: testUrl,
    log: (message) => console.log(message),
  });
  if (applied.length === 0) console.log("Test database migrations are current.");
} catch {
  console.error("Test-branch migration failed. Connection details are suppressed.");
  process.exit(1);
}

const childEnv = { ...process.env, DATABASE_URL_TEST: testUrl };
delete childEnv.DATABASE_URL;
delete childEnv.DATABASE_URL_UNPOOLED;

const playwrightCli = resolve("node_modules", "playwright", "cli.js");
const child = spawn(
  process.execPath,
  [playwrightCli, "test", "--config=playwright.integration.config.ts"],
  { env: childEnv, stdio: "inherit" },
);

child.on("error", () => {
  console.error("Could not start the PostgreSQL integration test runner.");
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
