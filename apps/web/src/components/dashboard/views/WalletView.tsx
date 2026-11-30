"use client";

import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowSquareOut, ArrowUp, Check, PlugsConnected, Power, Rocket, Terminal } from "@phosphor-icons/react";
import { STELLAR_CONFIG } from "@/lib/stellar";
import { fmtUsdc, shortAddr, usdc } from "../derive";
import { isContractId, useKW, useKwData } from "../KwContext";
import { Counter } from "../motion";
import { useShell } from "../Shell";
import { CopyButton, Field, PageHead, Segmented } from "../ui";
import { StatusBanners } from "./StatusBanners";

const EXPLORER = "https://stellar.expert/explorer/testnet/contract/";
const FUND_PRESETS = ["10.00", "25.00", "50.00"];

export function WalletView() {
  const kw = useKW();
  const { o } = useKwData();
  const { openKill } = useShell();

  const [draft, setDraft] = useState("");
  const [fund, setFund] = useState("25.00");
  const [out, setOut] = useState("5.00");
  const [sdkTab, setSdkTab] = useState<"ts" | "cli">("ts");

  const ownsActive = !!kw.owner && !!o?.ownerAddress && o.ownerAddress === kw.owner;
  const unreserved = usdc(o?.unreservedBalanceUsdc);
  const draftOk = isContractId(draft.trim());
  const outN = Number.parseFloat(out);
  const outErr = out && (!Number.isFinite(outN) || outN <= 0) ? "Enter a positive amount." : Number.isFinite(outN) && outN > unreserved && o ? `Only ${fmtUsdc(unreserved)} USDC is unreserved.` : "";

  const load = (e: FormEvent) => {
    e.preventDefault();
    if (kw.setWalletId(draft.trim())) setDraft("");
  };

  const steps = [
    { done: !!kw.owner, title: "Connect owner wallet", body: "Freighter, xBull, Lobstr or any Stellar Wallets Kit wallet. It signs every owner action." },
    { done: ownsActive, title: "Deploy your smart wallet", body: `One signature through KryptWardenFactory (${shortAddr(STELLAR_CONFIG.factoryContractId, 6, 4)}). Each wallet is an isolated Soroban custom account.` },
    { done: usdc(o?.walletBalanceUsdc) > 0, title: "Fund it with USDC", body: "Move Circle testnet USDC from your owner account into the wallet. Agents spend from here, never from your account." },
  ];

  const ts = `import { createKryptWarden } from "@kryptwarden/sdk";

const kw = createKryptWarden({
  walletAddress: "${kw.walletId}",
  agentSecretKey: process.env.KW_AGENT_SECRET_KEY!, // 0 XLM, stays on the agent
  network: "stellar:testnet",
});

// Drop-in fetch: settles <= auto-approve limit, waits for your approval above it
const res = await kw.fetch("https://demo-apis.kryptwarden.xyz/paid/search?q=stellar");
const data = await res.json();`;
  const cli = `# 1. Install the SDK in your agent project
npm install @kryptwarden/sdk

# 2. Generate the agent key on the agent's machine (0 XLM needed)
npx @kryptwarden/sdk keygen --out .env.agent

# 3. Register its public key in Register Agent, then run it
node --env-file=.env.agent agent.mjs`;

  return (
    <>
      <StatusBanners />
      <PageHead title="Wallet" sub="Your KryptWarden smart wallet holds the USDC. Only your owner key can fund it, withdraw unreserved funds or pull the kill switch." />

      <div className="bw-wallet-grid">
        <section className="bw-card bw-wallet-hero" data-intro="card" data-fx="glow" aria-labelledby="w-active-h">
          <div className="bw-card-head">
            <h2 id="w-active-h" className="bw-card-title">
              Active wallet
            </h2>
            <span className="bw-net">Testnet</span>
          </div>
          <p className="bw-keyrow bw-keyrow-full">
            <code>{kw.walletId}</code>
            <CopyButton text={kw.walletId} label="Copy wallet contract ID" />
            <a className="bw-icon-btn" href={`${EXPLORER}${kw.walletId}`} target="_blank" rel="noreferrer" aria-label="Open on Stellar Expert">
              <ArrowSquareOut size={14} />
            </a>
          </p>
          <dl className="bw-wallet-figs">
            <div>
              <dt>Balance</dt>
              <dd>
                <Counter value={usdc(o?.walletBalanceUsdc)} decimals={2} /> <small>USDC</small>
              </dd>
            </div>
            <div>
              <dt>Unreserved</dt>
              <dd>
                <Counter value={unreserved} decimals={2} /> <small>USDC</small>
              </dd>
            </div>
            <div>
              <dt>Owner</dt>
              <dd className="bw-wallet-owner">
                {o?.ownerAddress ? shortAddr(o.ownerAddress) : "—"}
                {ownsActive && <span className="bw-chip">You</span>}
              </dd>
            </div>
          </dl>
          <form className="bw-input-row" onSubmit={load}>
            <label htmlFor="w-load" className="bw-sr">
              Load another KryptWarden wallet contract
            </label>
            <input id="w-load" className="bw-input bw-mono" placeholder="Load another C… wallet" spellCheck={false} autoCapitalize="none" autoCorrect="off" value={draft} onChange={(e) => setDraft(e.target.value)} />
            <button className="bw-btn bw-btn-lg" type="submit" disabled={!draftOk}>
              Load
            </button>
            {kw.walletId !== STELLAR_CONFIG.demoWalletId && (
              <button className="bw-btn bw-btn-lg" type="button" onClick={() => kw.setWalletId(STELLAR_CONFIG.demoWalletId)}>
                Demo wallet
              </button>
            )}
          </form>
        </section>

        <section className="bw-card bw-kill-card" data-intro="card" data-paused={o?.paused || undefined} aria-labelledby="w-kill-h">
          <div className="bw-card-head">
            <h2 id="w-kill-h" className="bw-card-title">
              Kill switch
            </h2>
            <span className="bw-chip">OpenZeppelin Pausable</span>
          </div>
          <p className="bw-kill-copy">{o?.paused ? "Every agent payment and hold request is being rejected on-chain. Owner withdrawals still work." : "Freeze every agent on this wallet in one signed transaction. Owner withdrawals stay enabled."}</p>
          <button className="bw-killswitch" onClick={openKill} disabled={!o} aria-pressed={!!o?.paused} aria-label={o?.paused ? "Wallet paused — resume all agents" : "Wallet live — pause all agents"}>
            <span className="bw-killswitch-track">
              <span className="bw-killswitch-knob">
                <Power size={16} weight="bold" />
              </span>
            </span>
            <span className="bw-killswitch-label">{o ? (o.paused ? "Paused — resume agents" : "Live — pause all agents") : "Loading…"}</span>
          </button>
        </section>

        <section className="bw-card bw-steps-card" data-intro="card" aria-labelledby="w-setup-h">
          <h2 id="w-setup-h" className="bw-card-title">
            Set up a wallet
          </h2>
          <ol className="bw-steps">
            {steps.map((s, i) => (
              <li key={s.title} data-done={s.done || undefined}>
                <span className="bw-step" aria-hidden>
                  {s.done ? <Check size={12} weight="bold" /> : i + 1}
                </span>
                <div className="bw-steps-body">
                  <h3>
                    {s.title}
                    {s.done && <span className="bw-sr"> (done)</span>}
                  </h3>
                  <p>{s.body}</p>
                  {i === 0 &&
                    (kw.owner ? (
                      <p className="bw-steps-ok">Connected as {shortAddr(kw.owner)}</p>
                    ) : (
                      <button className="bw-btn bw-btn-lg" data-variant="primary" onClick={() => void kw.connect()} disabled={kw.busy === "connect"}>
                        <PlugsConnected size={16} /> {kw.busy === "connect" ? "Connecting…" : "Connect wallet"}
                      </button>
                    ))}
                  {i === 1 && (
                    <button className="bw-btn bw-btn-lg" data-variant={ownsActive ? undefined : "primary"} onClick={() => void kw.deployWallet()} disabled={!!kw.busy} aria-busy={kw.busy === "deploy-wallet"}>
                      <Rocket size={16} /> {kw.busy === "deploy-wallet" ? "Deploying on testnet…" : ownsActive ? "Deploy another wallet" : "Deploy wallet · 1 signature"}
                    </button>
                  )}
                  {i === 2 && (
                    <form
                      className="bw-fund"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void kw.fundWallet(fund.trim());
                      }}
                    >
                      <div className="bw-input-row">
                        <label htmlFor="w-fund" className="bw-sr">
                          USDC amount to deposit
                        </label>
                        <input id="w-fund" className="bw-input bw-mono" inputMode="decimal" value={fund} onChange={(e) => setFund(e.target.value)} />
                        <button className="bw-btn bw-btn-lg" data-variant="primary" type="submit" disabled={!!kw.busy} aria-busy={kw.busy === "fund-wallet"}>
                          <ArrowDown size={16} /> {kw.busy === "fund-wallet" ? "Signing…" : `Deposit ${fund || "—"}`}
                        </button>
                      </div>
                      <div className="bw-presets">
                        {FUND_PRESETS.map((p) => (
                          <button key={p} type="button" className="bw-chip" aria-pressed={fund === p} onClick={() => setFund(p)}>
                            {Number.parseFloat(p)} USDC
                          </button>
                        ))}
                        <a className="bw-link" href="https://faucet.circle.com/" target="_blank" rel="noreferrer">
                          Circle faucet <ArrowSquareOut size={12} />
                        </a>
                        <a className="bw-link" href="https://lab.stellar.org/account/fund?network=test" target="_blank" rel="noreferrer">
                          Stellar Lab <ArrowSquareOut size={12} />
                        </a>
                      </div>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="bw-card bw-withdraw" data-intro="card" aria-labelledby="w-out-h">
          <h2 id="w-out-h" className="bw-card-title">
            Withdraw unreserved USDC
          </h2>
          <p className="bw-kill-copy">Pending holds stay reserved 1:1 on-chain until they&apos;re approved, denied or expire, so only unreserved funds can leave.</p>
          <form
            className="bw-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!outErr) void kw.withdraw(out.trim());
            }}
          >
            <Field label={`Amount · ${fmtUsdc(unreserved)} available`} htmlFor="w-out" error={outErr || undefined}>
              <div className="bw-input-row">
                <input id="w-out" className="bw-input bw-mono" inputMode="decimal" value={out} onChange={(e) => setOut(e.target.value)} aria-invalid={!!outErr} aria-describedby="w-out-help" />
                <button type="button" className="bw-btn bw-btn-lg" onClick={() => setOut(unreserved.toFixed(2))} disabled={!unreserved}>
                  Max
                </button>
              </div>
            </Field>
            <button className="bw-btn bw-btn-lg" type="submit" disabled={!!outErr || !!kw.busy} aria-busy={kw.busy === "withdraw"}>
              <ArrowUp size={16} /> {kw.busy === "withdraw" ? "Signing…" : `Withdraw ${out || "—"} USDC`}
            </button>
          </form>
        </section>

        <section className="bw-card bw-sdk" data-intro="card" aria-labelledby="w-sdk-h">
          <div className="bw-card-head">
            <h2 id="w-sdk-h" className="bw-card-title">
              <Terminal size={16} /> Connect an agent · @kryptwarden/sdk
            </h2>
            <Segmented
              label="Snippet"
              value={sdkTab}
              onChange={setSdkTab}
              options={[
                { id: "ts", label: "TypeScript" },
                { id: "cli", label: "CLI" },
              ]}
            />
          </div>
          <div className="bw-code">
            <CopyButton text={sdkTab === "ts" ? ts : cli} label="Copy snippet" className="bw-btn bw-code-copy" />
            <pre key={sdkTab}>
              <code>{sdkTab === "ts" ? ts : cli}</code>
            </pre>
          </div>
        </section>
      </div>
    </>
  );
}
