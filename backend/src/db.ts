import pg from "pg";
import { config } from "./config.js";
import { logger } from "./utils/logger.js";

const { Pool } = pg;

// One secret (DATABASE_URL) takes priority; falls back to discrete PGHOST/PGUSER/...
// fields for local dev if it's not set. See .env.example.
export const pool = new Pool(
  config.db.connectionString
    ? {
        connectionString: config.db.connectionString,
        ssl: config.db.ssl ? { rejectUnauthorized: false } : undefined,
        max: 10,
        idleTimeoutMillis: 30_000,
      }
    : {
        host: config.db.host,
        port: config.db.port,
        database: config.db.database,
        user: config.db.user,
        password: config.db.password,
        ssl: config.db.ssl ? { rejectUnauthorized: false } : undefined,
        max: 10,
        idleTimeoutMillis: 30_000,
      }
);

pool.on("error", (err) => {
  logger.error("Unexpected error on idle Postgres client", err);
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<pg.QueryResult<T>> {
  const start = Date.now();
  const result = await pool.query<T>(text, params as never[]);
  const duration = Date.now() - start;
  if (duration > 200) {
    logger.warn(`Slow query (${duration}ms): ${text}`);
  }
  return result;
}

/** Anything that can run a query: the pool (default) or a client inside a transaction. */
export interface Queryable {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params?: unknown[]): Promise<pg.QueryResult<T>>;
}

/** Default Queryable: the shared pool (with slow-query logging). */
export const db: Queryable = { query };

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbConnection(): Promise<void> {
  const res = await pool.query("SELECT 1 as ok");
  if (res.rows[0]?.ok !== 1) {
    throw new Error("Database health check failed");
  }
}
