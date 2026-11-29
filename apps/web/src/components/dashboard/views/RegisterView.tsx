"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import * as StellarSdk from "@stellar/stellar-sdk";
import { Check, DiceFive, ShieldCheck, Warning } from "@phosphor-icons/react";
import { STELLAR_CONFIG } from "@/lib/stellar";
import { fmtUsdc, shortAddr } from "../derive";
import { ExposurePlanner } from "../ExposurePlanner";
import { useKW, useKwData } from "../KwContext";
import { ROUTES } from "../Sidebar";
import { CopyButton, Field, PageHead } from "../ui";
import { StatusBanners } from "./StatusBanners";

type Errors = Partial<Record<"name" | "pubKey" | "budget" | "limit" | "expiry" | "timeout" | "sellers", string>>;

const BUDGET_PRESETS = ["1.00", "5.00", "10.00", "25.00"];

export function RegisterView() {
  const kw = useKW();
  const { o, agents } = useKwData();
  const router = useRouter();

  const [name, setName] = useState("Procurement Agent");
  const [purpose, setPurpose] = useState("Purchases verified market and liquidity datasets via x402");
  const [pubKey, setPubKey] = useState("");
  const [budget, setBudget] = useState("5.00");
  const [limit, setLimit] = useState("1.00");
  const [expiry, setExpiry] = useState("30");
  const [timeout, setTimeoutMins] = useState("10");
  const [sellers, setSellers] = useState<string[]>(STELLAR_CONFIG.defaultSellers.map((s) => s.address));
  const [custom, setCustom] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [secret, setSecret] = useState<string | null>(null);

  const b = Number.parseFloat(budget);
  const l = Number.parseFloat(limit);
  const customOk = custom.trim() && StellarSdk.StrKey.isValidEd25519PublicKey(custom.trim());
  const sellerCount = sellers.length + (customOk ? 1 : 0);

  const validate = (only?: keyof Errors): Errors => {
    const e: Errors = {};
    if (!name.trim()) e.name = "Give the agent a clear name (e.g. Research Agent).";
    if (!StellarSdk.StrKey.isValidEd25519PublicKey(pubKey.trim())) e.pubKey = "Paste a valid 56-character G… public key from `kryptwarden keygen`, or generate a test key.";
    if (!Number.isFinite(b) || b <= 0) e.budget = "Daily budget must be greater than 0.00 USDC.";
    if (!Number.isFinite(l) || l < 0 || (Number.isFinite(b) && l > b)) e.limit = "Auto-approve limit must be between 0.00 and the daily budget.";
    if (!(Number.parseInt(expiry, 10) >= 1)) e.expiry = "At least 1 day.";
    if (!(Number.parseInt(timeout, 10) >= 1)) e.timeout = "At least 1 minute.";
    if (sellerCount === 0) e.sellers = "Allow at least one seller.";
    else if (custom.trim() && !customOk) e.sellers = "The custom seller must be a valid Stellar G… public key.";
    if (only) {
      setErrors((prev) => ({ ...prev, [only]: e[only] }));
      return e;
    }
    setErrors(e);
    return e;
  };
  const clear = (k: keyof Errors) => errors[k] && setErrors((p) => ({ ...p, [k]: undefined }));

  const generate = () => {
    const kp = StellarSdk.Keypair.random();
    setPubKey(kp.publicKey());
    setSecret(kp.secret());
    clear("pubKey");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validate();
    if (Object.values(errs).some(Boolean)) {
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
      return;
    }
    const key = pubKey.trim();
    const res = await kw.registerAgent({
      name: name.trim(),
      purpose: purpose.trim(),
      agentPublicKey: key,
      dailyBudgetUsdc: budget.trim(),
      autoApproveLimitUsdc: limit.trim(),
      expiryDays: Math.max(1, Number.parseInt(expiry, 10) || 30),
      timeoutMins: Math.max(1, Number.parseInt(timeout, 10) || 10),
      sellers: Array.from(new Set([...sellers, ...(customOk ? [custom.trim()] : [])])),
    });
    if (res.ok) router.push(`${ROUTES.agents}?agent=${key}`);
  };

  const draft = useMemo(() => ({ budget: Number.isFinite(b) && b > 0 ? b : 0, auto: Number.isFinite(l) ? l : 0 }), [b, l]);
  const busy = kw.busy === "register-agent";
  const sliderMax = Number.isFinite(b) && b > 0 ? b : 1;

  return (
    <>
      <StatusBanners />
      <PageHead title="Register Agent" sub="Generate the agent keypair on the agent's machine so its private key never touches a server. You sign the spending policy once; the wallet enforces it on every payment." />

      <form className="bw-register" onSubmit={submit} noValidate>
        <div className="bw-register-main">
          <section className="bw-card bw-form-card" data-intro="card" aria-labelledby="reg-id-h">
            <h2 id="reg-id-h" className="bw-card-title">
              <span className="bw-step">1</span> Identity
            </h2>
            <div className="bw-form-2">
              <Field label="Agent name" htmlFor="reg-name" required error={errors.name} hint="Shown in approvals and the ledger.">
                <input id="reg-name" className="bw-input" value={name} onChange={(e) => (setName(e.target.value), clear("name"))} onBlur={() => validate("name")} aria-invalid={!!errors.name} aria-describedby="reg-name-help" />
              </Field>
              <Field label="Purpose" htmlFor="reg-purpose" hint="Optional, for your own reference.">
                <input id="reg-purpose" className="bw-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} aria-describedby="reg-purpose-help" />
              </Field>
            </div>
            <Field label="Agent public key" htmlFor="reg-key" required error={errors.pubKey} hint={<>Run <code>npx @kryptwarden/sdk keygen --out .env.agent</code> on the agent&apos;s machine and paste the G… key.</>}>
              <div className="bw-input-row">
                <input
                  id="reg-key"
                  className="bw-input bw-mono"
                  placeholder="G…"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={pubKey}
                  onChange={(e) => (setPubKey(e.target.value), clear("pubKey"), setSecret(null))}
                  onBlur={() => pubKey && validate("pubKey")}
                  aria-invalid={!!errors.pubKey}
                  aria-describedby="reg-key-help"
                />
                <button type="button" className="bw-btn bw-btn-lg" onClick={generate}>
                  <DiceFive size={16} /> Test key
                </button>
              </div>
            </Field>
            {secret && (
              <div className="bw-secret" role="alert">
                <Warning size={18} weight="fill" />
                <div>
                  <p>
                    <b>Test secret — copy it now.</b> It only exists in this browser tab. Put it in the agent&apos;s <code>.env.agent</code> as <code>KW_AGENT_SECRET_KEY</code>. Use <code>keygen</code> for real agents.
                  </p>
                  <p className="bw-secret-row">
                    <code>{secret.slice(0, 6)}••••••••••••••••{secret.slice(-4)}</code>
                    <CopyButton text={secret} label="Copy secret key" className="bw-btn" />
                    <button type="button" className="bw-btn" onClick={() => setSecret(null)}>
                      <Check size={14} /> Saved it
                    </button>
                  </p>
                </div>
              </div>
            )}
          </section>

          <section className="bw-card bw-form-card" data-intro="card" aria-labelledby="reg-policy-h">
            <h2 id="reg-policy-h" className="bw-card-title">
              <span className="bw-step">2</span> Spending policy
            </h2>
            <div className="bw-form-2">
              <Field label="Daily budget (USDC)" htmlFor="reg-budget" required error={errors.budget} hint="Hard cap per UTC day, including holds.">
                <input id="reg-budget" className="bw-input bw-mono" inputMode="decimal" value={budget} onChange={(e) => (setBudget(e.target.value), clear("budget"))} onBlur={() => validate("budget")} aria-invalid={!!errors.budget} aria-describedby="reg-budget-help" />
                <div className="bw-presets" role="group" aria-label="Budget presets">
                  {BUDGET_PRESETS.map((p) => (
                    <button key={p} type="button" className="bw-chip" aria-pressed={budget === p} onClick={() => (setBudget(p), clear("budget"))}>
                      {Number.parseFloat(p)}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Auto-approve up to (USDC)" htmlFor="reg-limit" required error={errors.limit} hint="Larger payments wait for your signature. 0 = approve everything yourself.">
                <input id="reg-limit" className="bw-input bw-mono" inputMode="decimal" value={limit} onChange={(e) => (setLimit(e.target.value), clear("limit"))} onBlur={() => validate("limit")} aria-invalid={!!errors.limit} aria-describedby="reg-limit-help" />
                <input
                  type="range"
                  className="bw-range-input"
                  min={0}
                  max={sliderMax}
                  step={0.05}
                  value={Math.min(Number.isFinite(l) ? l : 0, sliderMax)}
                  onChange={(e) => (setLimit(Number(e.target.value).toFixed(2)), clear("limit"))}
                  aria-label="Auto-approve limit slider"
                  style={{ ["--fill" as string]: `${(Math.min(Number.isFinite(l) ? l : 0, sliderMax) / sliderMax) * 100}%` }}
                />
              </Field>
              <Field label="Key expires after (days)" htmlFor="reg-expiry" error={errors.expiry}>
                <input id="reg-expiry" className="bw-input bw-mono" inputMode="numeric" value={expiry} onChange={(e) => (setExpiry(e.target.value), clear("expiry"))} onBlur={() => validate("expiry")} aria-invalid={!!errors.expiry} aria-describedby="reg-expiry-help" />
              </Field>
              <Field label="Hold timeout (minutes)" htmlFor="reg-timeout" error={errors.timeout} hint="Unanswered holds are denied after this.">
                <input id="reg-timeout" className="bw-input bw-mono" inputMode="numeric" value={timeout} onChange={(e) => (setTimeoutMins(e.target.value), clear("timeout"))} onBlur={() => validate("timeout")} aria-invalid={!!errors.timeout} aria-describedby="reg-timeout-help" />
              </Field>
            </div>
          </section>

          <section className="bw-card bw-form-card" data-intro="card" aria-labelledby="reg-sellers-h">
            <h2 id="reg-sellers-h" className="bw-card-title">
              <span className="bw-step">3</span> Allowed sellers
            </h2>
            <fieldset className="bw-seller-pick" aria-describedby="reg-sellers-help">
              <legend className="bw-sr">On-chain seller allowlist</legend>
              {STELLAR_CONFIG.defaultSellers.map((s) => {
                const on = sellers.includes(s.address);
                return (
                  <label key={s.address} className="bw-seller-opt" data-on={on || undefined}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => {
                        setSellers((p) => (e.target.checked ? [...p, s.address] : p.filter((x) => x !== s.address)));
                        clear("sellers");
                      }}
                    />
                    <span className="bw-seller-check" aria-hidden>
                      <Check size={12} weight="bold" />
                    </span>
                    <span>
                      <b>{s.alias}</b>
                      <code>{shortAddr(s.address, 6, 4)}</code>
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <Field label="Additional seller (optional)" htmlFor="reg-custom" error={errors.sellers} hint="Any Stellar G… address that sells over x402.">
              <input id="reg-custom" className="bw-input bw-mono" placeholder="G…" spellCheck={false} autoCapitalize="none" autoCorrect="off" value={custom} onChange={(e) => (setCustom(e.target.value), clear("sellers"))} aria-invalid={!!errors.sellers} aria-describedby="reg-custom-help" />
            </Field>
            <p id="reg-sellers-help" className="bw-sr">
              Payments to sellers outside this list are rejected on-chain.
            </p>
          </section>
        </div>

        <aside className="bw-register-side">
          <section className="bw-card bw-summary" data-intro="card" aria-labelledby="sum-h">
            <h2 id="sum-h" className="bw-card-title">
              <ShieldCheck size={16} /> Policy in plain language
            </h2>
            <p className="bw-summary-text" aria-live="polite">
              <b>{name.trim() || "This agent"}</b> may spend at most <mark>{Number.isFinite(b) ? fmtUsdc(b) : "—"} USDC</mark> per UTC day across{" "}
              <mark>
                {sellerCount} seller{sellerCount === 1 ? "" : "s"}
              </mark>
              . Payments up to <mark>{Number.isFinite(l) ? fmtUsdc(l) : "—"} USDC</mark> settle instantly via x402; larger ones wait up to <mark>{timeout || "—"} min</mark> for your signature and are denied if you don&apos;t answer. The key expires in <mark>{expiry || "—"} days</mark>.
            </p>
            <button type="submit" className="bw-btn bw-btn-xl" data-variant="primary" disabled={!!kw.busy} aria-busy={busy}>
              {busy ? "Awaiting owner signature…" : `Sign & register · ${Number.isFinite(b) ? fmtUsdc(b) : "—"} USDC/day`}
            </button>
            {!kw.owner && <p className="bw-summary-note">You&apos;ll be asked to connect your owner wallet first.</p>}
          </section>
          <ExposurePlanner agents={agents} balanceUsdc={o?.walletBalanceUsdc ?? "0"} draft={draft} compact />
        </aside>
      </form>
    </>
  );
}
