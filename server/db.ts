import pg from "pg";
import { AppError, WORDS } from "./errors.js";
import { SCHEMA_SQL } from "./schema.js";

const { Pool, types } = pg;

// Keep DATE columns as "YYYY-MM-DD" text and bigint/count values as numbers (amounts are far
// below the largest whole number JavaScript can hold exactly).
types.setTypeParser(1082, (value: string) => value);
types.setTypeParser(20, (value: string) => Number(value));

export type Db = Pick<pg.PoolClient, "query">;

let pool: pg.Pool | undefined;
let schemaReady: Promise<void> | undefined;

/**
 * Turn whatever was pasted into DATABASE_URL into a usable connection string. Handles the whole
 * `psql 'postgresql://...'` line that Neon's Connect box offers, surrounding quotes and spaces,
 * and adds the secure-connection setting that hosted databases require.
 */
export function cleanConnectionString(raw: string): string {
  const found = raw.trim().match(/postgres(?:ql)?:\/\/[^\s'"]+/i);
  const url = new URL(found ? found[0] : raw.trim());
  url.searchParams.delete("channel_binding"); // node-postgres cannot negotiate it
  const local = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
  if (!local && !url.searchParams.has("sslmode") && !url.searchParams.has("ssl")) {
    url.searchParams.set("sslmode", "require");
  }
  return url.toString();
}

function connectionString(): string {
  const raw = process.env.DATABASE_URL;
  if (!raw || !raw.trim()) {
    console.error("DATABASE_URL is not set. Add your database connection string to .env (or to the Vercel environment variables).");
    throw new AppError(503, WORDS.unavailable);
  }
  try {
    return cleanConnectionString(raw);
  } catch {
    console.error("DATABASE_URL is not a valid connection string. It should look like postgresql://user:password@host/dbname?sslmode=require");
    throw new AppError(503, WORDS.unavailable);
  }
}

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: connectionString(),
      max: 5,
      idleTimeoutMillis: 10_000,
      // A sleeping hosted database can take a few seconds to wake on the first connection.
      connectionTimeoutMillis: 15_000,
    });
    // Without this handler an idle-connection error would crash the whole process.
    pool.on("error", (error) => console.error("Database pool error:", error.message));
  }
  return pool;
}

export async function closePool(): Promise<void> {
  schemaReady = undefined;
  if (pool) {
    const current = pool;
    pool = undefined;
    await current.end();
  }
}

const SCHEMA_LOCK = 7_274_002;

async function applySchema(): Promise<void> {
  const client = await getPool().connect();
  try {
    // One transaction with a transaction-level lock: safe when several instances start at once,
    // and works through a connection pooler (which doesn't support session-level locks).
    await client.query("BEGIN");
    await client.query("select pg_advisory_xact_lock($1)", [SCHEMA_LOCK]);
    await client.query(SCHEMA_SQL);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Create any missing tables. Runs once per server start. A failed attempt is retried next time. */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    const attempt = applySchema();
    schemaReady = attempt;
    attempt.catch(() => {
      if (schemaReady === attempt) schemaReady = undefined;
    });
  }
  return schemaReady;
}

function isTransient(error: unknown): boolean {
  const e = error as { code?: string; message?: string };
  const code = e?.code ?? "";
  const message = e?.message ?? "";
  return (
    ["ECONNRESET", "ETIMEDOUT", "EPIPE", "ECONNREFUSED", "57P01", "08006", "08001", "08003"].includes(code) ||
    /Connection terminated|timeout exceeded when trying to connect|terminating connection/i.test(message)
  );
}

/** If `error` means the database can't be reached or is set up wrongly, say why (for the log only). */
export function databaseProblem(error: unknown): string | null {
  const e = error as { code?: string; message?: string };
  const code = e?.code ?? "";
  const message = e?.message ?? "";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "The database address in DATABASE_URL can't be found. Check it for typos.";
  if (code === "ECONNREFUSED") return "The database refused the connection. Check that it is running and that DATABASE_URL is right.";
  if (code === "28P01" || code === "28000") return "The database rejected the user name or password in DATABASE_URL.";
  if (code === "3D000") return "The database named in DATABASE_URL doesn't exist.";
  if (code === "ETIMEDOUT" || /timeout exceeded when trying to connect/i.test(message)) return "Connecting to the database timed out.";
  if (/ssl|tls|certificate|insecure/i.test(message)) return "The secure connection to the database failed. DATABASE_URL should end with ?sslmode=require.";
  if (["57P03", "53300", "08006", "08001", "08003", "08004", "ECONNRESET", "EPIPE"].includes(code) || /Connection terminated|terminating connection/i.test(message)) {
    return "The database connection was interrupted.";
  }
  if (code === "42P01" || code === "42703") return "A database table or column is missing. Restart the server or run `npm run db:migrate`.";
  return null;
}

/** Run one query and return its rows. Retries once if a pooled connection went stale. */
export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  try {
    return (await getPool().query<T>(text, params)).rows;
  } catch (error) {
    if (!isTransient(error)) throw error;
    return (await getPool().query<T>(text, params)).rows;
  }
}

/** Run several statements atomically. */
export async function transaction<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection is already broken; releasing it below discards it.
    }
    throw error;
  } finally {
    client.release();
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === "23505";
}

export function isForeignKeyViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === "23503";
}
