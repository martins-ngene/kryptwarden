/* Landing copy and data. Every figure and address comes from the project README / testnet deployment. */

export const EXPLORER = "https://stellar.expert/explorer/testnet";

/** Developer portal (apps/docs), deployed separately on Vercel. */
export const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL || "https://developers.kryptwarden.xyz";

export const NAV_LINKS: { href: string; label: string; external?: boolean }[] = [
  { href: "#product", label: "Product" },
  { href: "#how", label: "How it works" },
  { href: "#developers", label: "Developers" },
  { href: "#testnet", label: "Testnet" },
  { href: "#pricing", label: "Pricing" },
  { href: DOCS_URL, label: "Docs", external: true },
];

export const STATS = [
  { value: 23, suffix: "/23", label: "Contract & SDK tests passing" },
  { value: 0, suffix: " XLM", label: "Held by any agent key" },
  { value: 5, suffix: "s", label: "Stellar settlement time" },
  { value: 1, suffix: " call", label: "To integrate — kw.fetch()" },
];

export const STACK = [
  "Stellar",
  "Soroban smart contracts",
  "OpenZeppelin Stellar v0.8.0",
  "x402 payments",
  "Circle USDC",
  "Stellar Wallets Kit",
  "Freighter · xBull · Lobstr",
  "PostgreSQL ledger",
];

export const PROBLEMS = [
  {
    n: "01",
    risk: "Unlimited treasury exposure",
    detail: "A hallucinating, buggy or prompt-injected agent with a funded key can drain the wallet in seconds.",
    fix: "Per-agent daily USDC budgets, enforced inside the wallet's __check_auth on every transfer.",
  },
  {
    n: "02",
    risk: "No human checkpoint",
    detail: "High-value or unusual purchases settle immediately, with nobody asked.",
    fix: "Payments above the auto-approve limit become on-chain holds that wait for your signature. Silence means no.",
  },
  {
    n: "03",
    risk: "Logs you can edit",
    detail: "Rules enforced only in an app server can be bypassed or rewritten if the backend is compromised.",
    fix: "Every settlement and rejection is a Soroban event, indexed and reconciled against chain state.",
  },
];

export const STEPS = [
  {
    title: "Deploy your smart wallet",
    body: "One signature through KryptWardenFactory creates an isolated Soroban custom account. Fund it with Circle USDC — agents spend from here, never from your account.",
  },
  {
    title: "Register an agent and its policy",
    body: "Give the agent a daily budget, an auto-approve limit, a seller allowlist and an expiry. Its key is generated on its own machine and holds 0 XLM.",
  },
  {
    title: "The agent pays with kw.fetch()",
    body: "When a paid API answers 402, the SDK signs a Soroban auth entry. Anything at or under the limit settles instantly through an unmodified x402 facilitator.",
  },
  {
    title: "Over the limit? You decide",
    body: "The relayer reserves budget as a hold and it lands in your Approvals inbox with a countdown. Approve with your wallet, or let it expire and fail closed.",
  },
];

export const FEATURES = [
  { id: "inbox", title: "Approvals inbox", body: "Live holds with a countdown, budget impact and one-signature approve or deny.", tone: "a" },
  { id: "kill", title: "One-tap kill switch", body: "OpenZeppelin Pausable freezes every agent on-chain while owner withdrawals keep working.", tone: "dark" },
  { id: "ledger", title: "Spend ledger", body: "Settled and rejected payments decoded from Soroban events, reconciled against chain state.", tone: "dark" },
  { id: "planner", title: "Exposure planner", body: "See worst-case daily exposure and wallet runway before you sign a policy.", tone: "dark" },
  { id: "relayer", title: "Zero-XLM relayer", body: "Holds are fee-sponsored after a free simulation, so agent keys never need gas.", tone: "dark" },
  { id: "x402", title: "Zero-fork x402", body: "Works with unmodified @x402/stellar facilitators. No custom events in __check_auth.", tone: "b" },
];

export const SDK_SNIPPET = `import { createKryptWarden } from "@kryptwarden/sdk";

const kw = createKryptWarden({
  walletAddress: process.env.KW_WALLET_ADDRESS!,
  agentSecretKey: process.env.KW_AGENT_SECRET_KEY!, // 0 XLM
  network: "stellar:testnet",
});

// <= $1.00 settles instantly. Above it, waits for you.
const res = await kw.fetch("https://demo-apis.kryptwarden.xyz/paid/search?q=soroban");`;

export const INSTALL = "npm install @kryptwarden/sdk";
export const KEYGEN = "npx @kryptwarden/sdk keygen --out .env.agent";

/** The shared demo wallet. Demo links pin it via ?wallet= so they never open a wallet you connected earlier. */
export const DEMO_WALLET_ID = process.env.NEXT_PUBLIC_DEMO_WALLET_ID || "CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO";
export const DEMO_HREF = `/dashboard?wallet=${DEMO_WALLET_ID}`;

export const CONTRACTS = [
  { label: "KryptWardenFactory", id: "CBZF662RUYLPS3UCSRQ2XJHMF6YMFZKHBUXHAIDRYNDAAUXWAGEV5XPR", kind: "contract" },
  { label: "Demo smart wallet", id: DEMO_WALLET_ID, kind: "contract" },
  { label: "Circle USDC (SAC)", id: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", kind: "contract" },
];

export const PROOFS = [
  { label: "Auto-approved x402 payment", detail: "0.05 USDC → search.demo", hash: "b29fa5082cbd7601e15a1e14c7290a481b371d9198a0994a50f7ee772188102e", tone: "ok" },
  { label: "Zero-XLM hold request", detail: "3.00 USDC → data.demo", hash: "d3b8e47dc7eab6a38d805937976a10c5f7c70c7b286abf9e36c45fa7f0538010", tone: "warn" },
  { label: "Owner approve_hold(#3)", detail: "Wallet signature", hash: "d8bf521f8331c4ff4bc523877c0b4a2010f8a245cd63c6bf68b4962c5ea822cd", tone: "ok" },
  { label: "Approved hold settled", detail: "3.00 USDC → data.demo", hash: "3473d66d2bc73802cc59a7df2b8955b77be3ad3f6486fe882ce8b16165aa5905", tone: "ok" },
  { label: "Policy rejection", detail: "REJECTED_SELLER → scrape.xyz", hash: "451aa27aa34e5d9958ddc6dd13c6ec43f43286d372866775d2c2e44d599bebd4", tone: "bad" },
  { label: "Policy rejection", detail: "REJECTED_BUDGET → data.demo", hash: "1159cf0659a0eb2b74ea6419daaee6d50fc75394a32ee5a476bc9e0e9ed9c256", tone: "bad" },
];

/** Old console deep links (/?tab=inbox) still resolve. */
export const LEGACY_TABS: Record<string, string> = {
  overview: "/dashboard/agents",
  inbox: "/dashboard/approvals",
  register: "/dashboard/agents/new",
  ledger: "/dashboard/ledger",
  setup: "/dashboard/wallet",
};

/** Plan 1 of the Phase 2 business model (docs/PHASE_1_AND_ROADMAP.md). Shown as "coming soon": everything is free on Testnet today. */
export const PRICING: {
  id: "free" | "pro" | "team";
  name: string;
  who: string;
  price: string;
  priceNote: string;
  featured?: boolean;
  features: string[];
}[] = [
  {
    id: "free",
    name: "Free",
    who: "Solo developers and hackathons",
    price: "$0",
    priceNote: "Free for everyone during Testnet",
    features: [
      "1 smart wallet",
      "A few agents with their own budgets",
      "Monthly payment volume cap",
      "30-day spend ledger history",
      "Open-source contracts and SDK",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    who: "Startups running agents in production",
    price: "Monthly",
    priceNote: "Pricing announced at Mainnet launch",
    featured: true,
    features: [
      "Everything in Free",
      "More agents and higher volume",
      "Full ledger history",
      "Approval alerts by email, Slack or Telegram",
      "Approve holds from your phone",
      "CSV and accounting export",
    ],
  },
  {
    id: "team",
    name: "Team",
    who: "Companies with a finance team",
    price: "Custom",
    priceNote: "Talk to us",
    features: [
      "Everything in Pro",
      "Multiple approvers above a set amount",
      "Roles and SSO",
      "Audit reports",
      "SLA",
      "Self-hosted licence",
    ],
  },
];

