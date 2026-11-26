import path from "node:path";
import fs from "node:fs/promises";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

export interface QueryExecutor {
  query<T extends Record<string, any> = Record<string, any>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

export async function createDatabase(opts: {
  databaseUrl?: string;
  pgliteDir?: string;
} = {}): Promise<QueryExecutor> {
  const dbUrl = opts.databaseUrl ?? process.env.DATABASE_URL;
  let executor: QueryExecutor;

  if (dbUrl && dbUrl.trim().length > 0) {
    const pool = new pg.Pool({ connectionString: dbUrl });
    executor = {
      query: async <T extends Record<string, any>>(sql: string, params: unknown[] = []) => {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[] };
      },
      close: async () => {
        await pool.end();
      },
    };
  } else {
    const dataDir = opts.pgliteDir ?? process.env.PGLITE_DATA_DIR;
    if (dataDir && dataDir !== "memory://") {
      await fs.mkdir(path.dirname(dataDir), { recursive: true });
    }
    const pglite =
      !dataDir || dataDir === "memory://" ? new PGlite() : new PGlite(dataDir);
    executor = {
      query: async <T extends Record<string, any>>(sql: string, params: unknown[] = []) => {
        const res = await pglite.query<T>(sql, params);
        return { rows: res.rows };
      },
      close: async () => {
        await pglite.close();
      },
    };
  }

  await migrateSchema(executor);
  return executor;
}

async function migrateSchema(db: QueryExecutor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS tracked_wallets (
      wallet_address TEXT PRIMARY KEY,
      last_indexed_ledger INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS agent_metadata (
      wallet_address TEXT NOT NULL,
      agent_public_key TEXT NOT NULL,
      name TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (wallet_address, agent_public_key)
    );
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS seller_aliases (
      seller_address TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS spend_ledger (
      id TEXT PRIMARY KEY,
      wallet_address TEXT NOT NULL,
      agent_public_key TEXT NOT NULL,
      seller_address TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'x402',
      amount_stroops TEXT NOT NULL,
      decision TEXT NOT NULL,
      reason TEXT NOT NULL,
      hold_id INTEGER,
      policy_version INTEGER NOT NULL DEFAULT 1,
      tx_hash TEXT NOT NULL,
      event_id TEXT NOT NULL,
      ledger_seq INTEGER NOT NULL,
      ledger_timestamp BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_spend_ledger_wallet_time
    ON spend_ledger (wallet_address, ledger_timestamp DESC);
  `);
}
