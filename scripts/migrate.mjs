import { neonConfig, Pool } from "@neondatabase/serverless";
import WebSocket from "ws";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MIGRATIONS_DIRECTORY = fileURLToPath(new URL("../migrations/", import.meta.url));
neonConfig.webSocketConstructor = WebSocket;
const TRACKING_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS briefready_schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )
`;
const MIGRATION_LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtext('briefready_schema_migrations'))";

/**
 * @typedef {{
 *   query: (statement: string, values?: unknown[]) => Promise<{ rows: Array<{ name?: string }> }>,
 *   release: () => void
 * }} MigrationClient
 */
/**
 * @typedef {{
 *   connect: () => Promise<MigrationClient>,
 *   end: () => Promise<void>
 * }} MigrationPool
 */

function assertDirectConnectionString(connectionString) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("The migration connection URL is invalid.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("The migration connection URL must use PostgreSQL.");
  }
  if (url.hostname.toLowerCase().includes("-pooler.")) {
    throw new Error("Migrations require a direct Neon URL. Set DATABASE_URL_UNPOOLED or use a direct DATABASE_URL.");
  }
}

/** @param {Record<string, string | undefined>} [environment=process.env] */
export function getMigrationConnectionString(environment = process.env) {
  const connectionString = environment.DATABASE_URL_UNPOOLED || environment.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Set DATABASE_URL_UNPOOLED or a direct DATABASE_URL before running migrations.");
  }
  assertDirectConnectionString(connectionString);
  return connectionString;
}

/**
 * @param {{
 *   connectionString: string,
 *   createPool?: (url: string) => MigrationPool,
 *   migrationsDirectory?: string,
 *   log?: (message: string) => void
 * }} options
 */
export async function runMigrations({
  connectionString,
  createPool = (url) => new Pool({ connectionString: url }),
  migrationsDirectory = MIGRATIONS_DIRECTORY,
  log = () => {},
}) {
  assertDirectConnectionString(connectionString);
  const pool = createPool(connectionString);
  let client;
  let transactionOpen = false;
  let failure;
  const appliedMigrations = [];

  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query(MIGRATION_LOCK_SQL);
    await client.query(TRACKING_TABLE_SQL);

    const result = await client.query("SELECT name FROM briefready_schema_migrations");
    const appliedNames = new Set(result.rows.map((row) => row.name));
    const files = (await readdir(migrationsDirectory))
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort();

    for (const name of files) {
      if (appliedNames.has(name)) continue;
      const contents = await readFile(join(migrationsDirectory, name), "utf8");
      const statements = contents.split(";").map((part) => part.trim()).filter(Boolean);
      for (const statement of statements) {
        await client.query(statement);
      }
      await client.query(
        "INSERT INTO briefready_schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING",
        [name],
      );
      appliedMigrations.push(name);
    }

    await client.query("COMMIT");
    transactionOpen = false;
  } catch (error) {
    failure = error;
    if (client && transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        failure = new AggregateError([error, rollbackError], "Migration failed and rollback also failed.");
      }
    }
  } finally {
    try {
      client?.release();
    } catch (releaseError) {
      failure = failure
        ? new AggregateError([failure, releaseError], "Migration failed and the database client could not be released.")
        : releaseError;
    }
    try {
      await pool.end();
    } catch (closeError) {
      failure = failure
        ? new AggregateError([failure, closeError], "Migration failed and the database pool could not be closed.")
        : closeError;
    }
  }

  if (failure) throw failure;
  for (const name of appliedMigrations) log(`Applied migration ${name}`);
  return appliedMigrations;
}

async function main() {
  const connectionString = getMigrationConnectionString();
  const applied = await runMigrations({
    connectionString,
    createPool: (url) => new Pool({ connectionString: url }),
    log: (message) => console.log(message),
  });
  if (applied.length === 0) console.log("No unapplied migrations.");
}

const entrypoint = process.argv[1] ? pathToFileURL(process.argv[1]).href : undefined;
if (import.meta.url === entrypoint) {
  main().catch((error) => {
    const name = error instanceof AggregateError ? "AggregateError" : error?.name;
    const code = typeof error?.code === "string" && /^[A-Za-z0-9_]+$/.test(error.code) ? ` (${error.code})` : "";
    console.error(`Database migration failed (${name || "Error"})${code}. Check the direct database connection and migration files.`);
    process.exitCode = 1;
  });
}
