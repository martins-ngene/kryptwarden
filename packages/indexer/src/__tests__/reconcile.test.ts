import { describe, expect, it } from "vitest";
import { createDatabase } from "../db.js";

describe("@kryptwarden/indexer PGlite schema & idempotency", () => {
  it("initializes tables and enforces idempotent spend_ledger primary keys", async () => {
    const db = await createDatabase({ pgliteDir: "memory://" });
    try {
      await db.query(
        `INSERT INTO spend_ledger (
          id, wallet_address, agent_public_key, seller_address, payment_method,
          amount_stroops, decision, reason, hold_id, policy_version,
          tx_hash, event_id, ledger_seq, ledger_timestamp
        ) VALUES ($1,$2,$3,$4,'x402',$5,'Settled','Auto-approved',NULL,1,$6,$7,100,1795730000)
        ON CONFLICT (id) DO NOTHING`,
        ["tx1:ev1", "CWALLET", "GAGENT", "GSELLER", "500000", "tx1", "ev1"]
      );
      // Duplicate insert must be ignored cleanly
      await db.query(
        `INSERT INTO spend_ledger (
          id, wallet_address, agent_public_key, seller_address, payment_method,
          amount_stroops, decision, reason, hold_id, policy_version,
          tx_hash, event_id, ledger_seq, ledger_timestamp
        ) VALUES ($1,$2,$3,$4,'x402',$5,'Settled','Auto-approved',NULL,1,$6,$7,100,1795730000)
        ON CONFLICT (id) DO NOTHING`,
        ["tx1:ev1", "CWALLET", "GAGENT", "GSELLER", "500000", "tx1", "ev1"]
      );

      const res = await db.query<{ count: string }>(
        `SELECT COUNT(*)::TEXT AS count FROM spend_ledger WHERE wallet_address = 'CWALLET'`
      );
      expect(res.rows[0]?.count).toBe("1");
    } finally {
      await db.close();
    }
  });
});
