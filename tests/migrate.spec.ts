import { expect, test } from "@playwright/test";
import { getMigrationConnectionString, runMigrations } from "../scripts/migrate.mjs";

function fakePool({ applied = [], failOn }: { applied?: string[]; failOn?: string } = {}) {
  const calls: string[] = [];
  let released = false;
  let ended = false;
  const client = {
    async query(statement: string) {
      const normalized = statement.replace(/\s+/g, " ").trim();
      calls.push(normalized);
      if (failOn && normalized.includes(failOn)) throw new Error("simulated migration failure");
      if (normalized === "SELECT name FROM briefready_schema_migrations") {
        return { rows: applied.map((name) => ({ name })) };
      }
      return { rows: [] };
    },
    release() {
      released = true;
    },
  };
  const pool = {
    async connect() {
      return client;
    },
    async end() {
      ended = true;
    },
  };
  return {
    pool,
    calls,
    isReleased: () => released,
    isEnded: () => ended,
  };
}

const directUrl = "postgresql://test@db.example.test/briefready";

test("applies pending migrations and records them in one transaction", async () => {
  const fake = fakePool();
  const applied = await runMigrations({
    connectionString: directUrl,
    createPool: () => fake.pool,
  });

  expect(applied).toEqual(["0001_analysis_sessions.sql", "0002_checklist_state.sql", "0003_marketplace.sql", "0004_project_clarifications.sql", "0005_project_messaging.sql"]);
  expect(fake.calls[0]).toBe("BEGIN");
  expect(fake.calls.some((call) => call.startsWith("SELECT pg_advisory_xact_lock"))).toBe(true);
  expect(fake.calls.some((call) => call.startsWith("CREATE TABLE IF NOT EXISTS briefready_schema_migrations"))).toBe(true);
  expect(fake.calls.some((call) => call.startsWith("CREATE TABLE IF NOT EXISTS analysis_sessions"))).toBe(true);
  expect(fake.calls.some((call) => call.startsWith("CREATE INDEX IF NOT EXISTS analysis_sessions_updated_at_idx"))).toBe(true);
  expect(fake.calls).toContain("ALTER TABLE analysis_sessions ADD COLUMN IF NOT EXISTS checklist jsonb");
  expect(fake.calls.some((call) => call.startsWith("CREATE TABLE IF NOT EXISTS accounts"))).toBe(true);
  expect(fake.calls.some((call) => call.startsWith("CREATE TABLE IF NOT EXISTS marketplace_projects"))).toBe(true);
  expect(fake.calls.some((call) => call.startsWith("CREATE TABLE IF NOT EXISTS project_clarifications"))).toBe(true);
  expect(fake.calls.some((call) => call.startsWith("CREATE TABLE IF NOT EXISTS project_conversations"))).toBe(true);
  expect(fake.calls.some((call) => call.startsWith("INSERT INTO briefready_schema_migrations"))).toBe(true);
  expect(fake.calls.at(-1)).toBe("COMMIT");
  expect(fake.isReleased()).toBe(true);
  expect(fake.isEnded()).toBe(true);
});

test("rolls back a failed migration and closes the client and pool", async () => {
  const fake = fakePool({ failOn: "CREATE INDEX IF NOT EXISTS" });

  await expect(runMigrations({
    connectionString: directUrl,
    createPool: () => fake.pool,
  })).rejects.toThrow("simulated migration failure");

  expect(fake.calls).toContain("ROLLBACK");
  expect(fake.calls).not.toContain("COMMIT");
  expect(fake.isReleased()).toBe(true);
  expect(fake.isEnded()).toBe(true);
});

test("applies only migrations that are not recorded yet", async () => {
  const fake = fakePool({ applied: ["0001_analysis_sessions.sql", "0002_checklist_state.sql", "0003_marketplace.sql"] });
  const applied = await runMigrations({
    connectionString: directUrl,
    createPool: () => fake.pool,
  });

  expect(applied).toEqual(["0004_project_clarifications.sql", "0005_project_messaging.sql"]);
  expect(fake.calls.some((call) => call.startsWith("CREATE TABLE IF NOT EXISTS analysis_sessions"))).toBe(false);
  expect(fake.calls.at(-1)).toBe("COMMIT");
  expect(fake.isReleased()).toBe(true);
  expect(fake.isEnded()).toBe(true);
});

test("prefers an unpooled URL and rejects pooled URLs for migrations", () => {
  const pooledUrl = "postgresql://test@db-pooler.example.test/briefready";
  expect(getMigrationConnectionString({ DATABASE_URL: pooledUrl, DATABASE_URL_UNPOOLED: directUrl })).toBe(directUrl);
  expect(() => getMigrationConnectionString({ DATABASE_URL: pooledUrl })).toThrow("Migrations require a direct Neon URL");
});
