import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Address, Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { createDatabase } from "../db.js";
import { syncWalletEvents } from "../poller.js";

/**
 * Regression test for the history gap seen in production: a wallet whose payments happened
 * long before the indexer started tracking it, and a range wider than one request/page.
 * The mock RPC behaves like Stellar RPC: getEvents only returns events inside
 * [startLedger, endLedger) and at most `limit` of them.
 */

const OLDEST = 1_000;
const LATEST = 13_000; // 12,000 ledgers of retained history: several scan windows
const WALLET = StrKey.encodeContract(Buffer.alloc(32, 7));
const USDC = StrKey.encodeContract(Buffer.alloc(32, 9));
const AGENT = Keypair.random();
const SELLER = Keypair.random().publicKey();

type MockEvent = { ledger: number; id: string; txHash: string; topic: string[]; value: string };

function rejectionEvent(ledger: number, n: number): MockEvent {
  const value = nativeToScVal(
    {
      seller: Address.fromString(SELLER),
      amount: nativeToScVal(2_000_000n, { type: "i128" }),
      reason_code: nativeToScVal(2, { type: "u32" }),
      policy_version: nativeToScVal(1, { type: "u32" }),
    },
    {}
  );
  return {
    ledger,
    id: `${String(ledger).padStart(19, "0")}-${String(n).padStart(10, "0")}`,
    txHash: `${ledger.toString(16).padStart(8, "0")}${n.toString(16).padStart(56, "0")}`,
    topic: [
      xdr.ScVal.scvSymbol("payment_rejected").toXDR("base64"),
      xdr.ScVal.scvBytes(AGENT.rawPublicKey()).toXDR("base64"),
    ],
    value: value.toXDR("base64"),
  };
}

// One rejection early in the window (the "4 days ago" case), a burst bigger than one page
// in a single window, and one recent event.
const EVENTS: MockEvent[] = [
  rejectionEvent(1_500, 1),
  ...Array.from({ length: 620 }, (_, i) => rejectionEvent(6_000 + Math.floor(i / 3), i + 2)),
  rejectionEvent(12_990, 999),
];

let server: http.Server;
let rpcUrl = "";
const calls: Array<{ startLedger: number; endLedger?: number; limit?: number }> = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { id, method, params } = JSON.parse(body);
      const reply = (result: unknown) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
      };
      if (method === "getHealth") {
        return reply({ status: "healthy", latestLedger: LATEST, oldestLedger: OLDEST, ledgerRetentionWindow: LATEST - OLDEST });
      }
      if (method === "getLatestLedger") {
        return reply({ id: "x", protocolVersion: 23, sequence: LATEST });
      }
      if (method === "getEvents") {
        const limit: number = params.pagination?.limit ?? 100; // SDK sends the page size as pagination.limit
        calls.push({ startLedger: params.startLedger, endLedger: params.endLedger, limit });
        const wantsWallet = params.filters.some((f: any) => f.contractIds?.includes(WALLET));
        const end = params.endLedger ?? params.startLedger + 100; // like RPC: no end → short scan
        const matches = wantsWallet
          ? EVENTS.filter((e) => e.ledger >= params.startLedger && e.ledger < end).slice(0, limit)
          : [];
        return reply({
          latestLedger: LATEST,
          oldestLedger: OLDEST,
          cursor: matches.at(-1)?.id ?? "",
          events: matches.map((e) => ({
            type: "contract",
            ledger: e.ledger,
            ledgerClosedAt: new Date(1_795_000_000_000 + e.ledger * 5_000).toISOString(),
            contractId: WALLET,
            id: e.id,
            inSuccessfulContractCall: true,
            txHash: e.txHash,
            topic: e.topic,
            value: e.value,
          })),
        });
      }
      res.statusCode = 404;
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  rpcUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("syncWalletEvents back-fill", () => {
  it("indexes every retained event for a newly tracked wallet, across windows and pages", async () => {
    const db = await createDatabase({ pgliteDir: "memory://" });
    try {
      const opts = { db, rpcUrl, networkPassphrase: "Test SDF Network ; September 2015", usdcSacAddress: USDC };
      await syncWalletEvents(WALLET, opts);

      const count = await db.query<{ n: string }>(
        `SELECT COUNT(*)::TEXT AS n FROM spend_ledger WHERE wallet_address = $1 AND decision = 'Rejected'`,
        [WALLET]
      );
      expect(count.rows[0]?.n).toBe(String(EVENTS.length));

      const cursor = await db.query<{ last_indexed_ledger: number }>(
        `SELECT last_indexed_ledger FROM tracked_wallets WHERE wallet_address = $1`,
        [WALLET]
      );
      expect(Number(cursor.rows[0]?.last_indexed_ledger)).toBe(LATEST + 1);

      // Every request is bounded and starts no earlier than the RPC's oldest ledger
      expect(calls.every((c) => typeof c.endLedger === "number" && c.startLedger >= OLDEST)).toBe(true);

      // A second sync is a no-op: nothing re-inserted, nothing skipped
      calls.length = 0;
      await syncWalletEvents(WALLET, opts);
      const again = await db.query<{ n: string }>(`SELECT COUNT(*)::TEXT AS n FROM spend_ledger`);
      expect(again.rows[0]?.n).toBe(String(EVENTS.length));
    } finally {
      await db.close();
    }
  });

  it("shares one in-flight sync per wallet", async () => {
    const db = await createDatabase({ pgliteDir: "memory://" });
    try {
      const opts = { db, rpcUrl, networkPassphrase: "Test SDF Network ; September 2015", usdcSacAddress: USDC };
      const a = syncWalletEvents(WALLET, opts);
      const b = syncWalletEvents(WALLET, opts);
      expect(a).toBe(b);
      await a;
    } finally {
      await db.close();
    }
  });
});
