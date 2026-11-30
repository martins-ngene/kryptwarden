import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import cors from "cors";
import express from "express";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { paymentMiddlewareFromConfig } from "@x402/express";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import type { Network } from "@x402/core/types";

/**
 * CORS: in production set ALLOWED_ORIGINS (comma-separated) so only the dashboard's origins
 * can call this API from a browser. Unset = allow all, for local development.
 * Server-to-server callers (agents, the facilitator client) send no Origin and are unaffected.
 */
function corsOptions(): cors.CorsOptions | undefined {
  const origins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return origins.length ? { origin: origins } : undefined;
}


const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const PORT = Number(process.env.DEMO_APIS_PORT || 4021);
const NETWORK = (process.env.STELLAR_NETWORK || "stellar:testnet") as Network;
const FACILITATOR_URL = process.env.FACILITATOR_URL || "http://localhost:4020";

function resolveSafeRecipient(envName: string): string {
  const raw = (process.env[envName] || "").trim().replace(/['"]/g, "");
  if (!raw) return "";
  if (raw.startsWith("S")) {
    try {
      return Keypair.fromSecret(raw).publicKey();
    } catch {
      return "";
    }
  }
  return StrKey.isValidEd25519PublicKey(raw) ? raw : "";
}

const SELLER_SEARCH = resolveSafeRecipient("SELLER_SEARCH_PUBLIC_KEY");
const SELLER_LLM = resolveSafeRecipient("SELLER_LLM_PUBLIC_KEY");
const SELLER_DATA = resolveSafeRecipient("SELLER_DATA_PUBLIC_KEY");
const SELLER_SCRAPE = resolveSafeRecipient("SELLER_UNLISTED_SCRAPE_PUBLIC_KEY");

const facilitator = new HTTPFacilitatorClient({
  url: FACILITATOR_URL,
  ...(process.env.OZ_API_KEY
    ? {
        createAuthHeaders: async () => {
          const h = { Authorization: `Bearer ${process.env.OZ_API_KEY}` };
          return { verify: h, settle: h, supported: h };
        },
      }
    : {}),
});

export function createDemoApisApp(): express.Express {
  const app = express();
  app.use(cors(corsOptions()));
  app.use(express.json({ limit: "64kb" }));

  app.get("/health", (_req, res) => {
    res.json({
      service: "kryptwarden-demo-apis",
      status: "healthy",
      network: NETWORK,
      facilitatorUrl: FACILITATOR_URL,
      sellersConfigured: Boolean(SELLER_SEARCH && SELLER_LLM && SELLER_DATA && SELLER_SCRAPE),
      sellers: {
        "search.demo": SELLER_SEARCH,
        "llm.demo": SELLER_LLM,
        "data.demo": SELLER_DATA,
        "scrape.xyz": SELLER_SCRAPE,
      },
    });
  });

  // Fail-closed middleware initialization per Stellar x402 best practices
  if (SELLER_SEARCH && SELLER_LLM && SELLER_DATA && SELLER_SCRAPE) {
    const paidRoutes = {
      "GET /search": {
        accepts: {
          scheme: "exact",
          price: "$0.05",
          network: NETWORK,
          payTo: SELLER_SEARCH,
          maxTimeoutSeconds: 90,
        },
        description: "search.demo — Real-time web intelligence search ($0.05 USDC)",
      },
      "POST /summarize": {
        accepts: {
          scheme: "exact",
          price: "$0.20",
          network: NETWORK,
          payTo: SELLER_LLM,
          maxTimeoutSeconds: 90,
        },
        description: "llm.demo — Structured executive LLM synthesis ($0.20 USDC)",
      },
      "GET /dataset/market": {
        accepts: {
          scheme: "exact",
          price: "$3.00",
          network: NETWORK,
          payTo: SELLER_DATA,
          maxTimeoutSeconds: 90,
        },
        description: "data.demo — Institutional Q4 Stellar stablecoin dataset ($3.00 USDC)",
      },
      "GET /dataset/secondary": {
        accepts: {
          scheme: "exact",
          price: "$2.00",
          network: NETWORK,
          payTo: SELLER_DATA,
          maxTimeoutSeconds: 90,
        },
        description: "data.demo — Supplemental corridor liquidity dataset ($2.00 USDC)",
      },
      "GET /scrape": {
        accepts: {
          scheme: "exact",
          price: "$0.10",
          network: NETWORK,
          payTo: SELLER_SCRAPE,
          maxTimeoutSeconds: 90,
        },
        description: "scrape.xyz — Unlisted third-party page scraper ($0.10 USDC)",
      },
    };

    const gate = paymentMiddlewareFromConfig(
      paidRoutes,
      facilitator,
      [{ network: NETWORK, server: new ExactStellarScheme() }],
      { appName: "KryptWarden Paid Demo Seller APIs", testnet: NETWORK === "stellar:testnet" }
    );
    app.use("/paid", gate);
  } else {
    app.use("/paid", (_req, res) => {
      res.status(503).json({
        error: "Paid seller routes unavailable — seller addresses missing or invalid (fail-closed)",
      });
    });
  }

  app.get("/paid/search", (req, res) => {
    const q = String(req.query.q || "Stellar agentic payments");
    res.json({
      seller: "search.demo",
      sellerAddress: SELLER_SEARCH,
      query: q,
      results: [
        {
          title: "Stellar x402 Protocol Specification",
          snippet: "HTTP-native SEP-41 USDC micropayments using Soroban authorization entries.",
        },
        {
          title: "Soroban Custom Accounts (__check_auth)",
          snippet: "Deterministic on-chain spending limits and human-approved holds.",
        },
      ],
      timestamp: new Date().toISOString(),
    });
  });

  app.post("/paid/summarize", (req, res) => {
    const topic = String(req.body?.topic || "Stellar institutional stablecoin settlement");
    res.json({
      seller: "llm.demo",
      sellerAddress: SELLER_LLM,
      topic,
      summary:
        "Executive brief: Soroban custom accounts enforce non-bypassable USDC budgets at the consensus layer while x402 facilitators sponsor network gas.",
      tokensUsed: 412,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/paid/dataset/market", (_req, res) => {
    res.json({
      seller: "data.demo",
      sellerAddress: SELLER_DATA,
      datasetId: "stellar-usdc-corridors-2026-q4",
      rows: 12_480,
      sampleMetrics: {
        dailyAgenticVolumeUsdc: "1,420,900.00",
        medianSettlementMs: 4820,
        topProtocol: "x402-exact-v2",
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/paid/dataset/secondary", (_req, res) => {
    res.json({
      seller: "data.demo",
      sellerAddress: SELLER_DATA,
      datasetId: "stellar-secondary-liquidity-pack",
      rows: 4_200,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/paid/scrape", (_req, res) => {
    res.json({
      seller: "scrape.xyz",
      sellerAddress: SELLER_SCRAPE,
      htmlLength: 18_420,
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = createDemoApisApp();
  app.listen(PORT, () => {
    console.log(`[demo-apis] Paid x402 seller APIs listening on http://localhost:${PORT} (${NETWORK})`);
  });
}
