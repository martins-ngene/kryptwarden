# KryptWarden — Phase 1 Buildathon Task Tracker (`todo.md`)

## Phase 0: Architecture, Security Review & Scope Baseline
- [x] Audit Product Brief, Stellar Dev Skills, `@x402/stellar@2.32.0`, and OpenZeppelin `v0.8.0`
- [x] Incorporate security review fixes (Hold Relayer, domain-separated XDR sigs, event-free `__check_auth`, fresh 402 re-fetch, hold/relayer DoS bounds)
- [x] Create `.gitignore` (excluding `RESUME.md`), `docs/PHASE_1_AND_ROADMAP.md`, and `docs/ARCHITECTURE_DEEP_DIVE.md` with PNG diagrams
- [x] Confirm technology choices with builder and kick off implementation

## Day 1: Monorepo Foundation & Smart Wallet Core (Tests 1–8)
- [x] Scaffold `pnpm` + Turborepo workspace (`contracts/`, `packages/*`, `apps/web`, `examples/*`)
- [x] Write Soroban TDD Tests 1–8 (`deploy`, `register_agent`, `non_owner_rejected`, `auto_approve_pay`, `unregistered_key`, `unlisted_seller`, `exceed_budget`, `over_limit_no_hold`)
- [x] Implement `KryptWardenWallet` with OpenZeppelin `Ownable`, `Pausable`, `Upgradeable`, and event-free `__check_auth`

## Day 2: Holds, Rollover, Revocation, Factory & Stellar Testnet Deploy (Tests 9–21)
- [x] Write Soroban TDD Tests 9–21 + Section 3 & OpenZeppelin hardening test (23/23 passing)
- [x] Implement holds, domain-separated `SignedAgentIntent` verification, lazy + explicit expiry, rollover, `revoke_agent`, `withdraw`, `record_rejected_attempt`, and `KryptWardenFactory`
- [x] Deploy `KryptWardenFactory` and pre-funded Demo `KryptWardenWallet` (50.00 USDC) to Stellar Testnet; record contract IDs & tx hashes

## Day 3 & Day 4: Zero-Fork x402 Facilitator, Hold Relayer, SDK, Demo APIs & Research Agent
- [x] Build `packages/facilitator` (unmodified `@x402/stellar` `ExactStellarScheme` + rate-limited `/relayer/hold` & `/relayer/rejection`)
- [x] Build all paid routes (`search.demo`, `llm.demo`, `data.demo`, and unlisted `scrape.xyz`) in `packages/demo-apis`
- [x] Build `@kryptwarden/sdk` (`kryptwarden.fetch()`, hold flow + fresh-402 anti-bait-and-switch check, `kryptwarden keygen` CLI, typed errors) + `examples/research-agent`
- [x] Verify live zero-XLM x402 payment, hold approval, fresh-402 settlement, and rejection audit on Stellar Testnet

## Day 5: Event Indexer, Reconciliation API & Owner Dashboard
- [x] Build `packages/indexer` Soroban RPC `getEvents` + CAP-71 `sorobanCredentialsAddressV2` auth-XDR attribution poller + Spend & Holds REST API + On-Chain Reconciliation check
- [x] Build `apps/web` Next.js 15 Owner Dashboard (Wallet Setup + 1-sig Factory deploy, Policy Planner & Registration, Live Approvals Inbox, Agent Detail, Spend Ledger, OpenZeppelin Kill Switch)

## Day 6 & Day 7: End-to-End Verification (Tests 22–23), Security Docs & Submission Polish
- [x] Verify Test 22 (live x402 E2E) and Test 23 (dashboard reconciliation 100% match) + automated test suites
- [x] Write `README.md`, `docs/SECURITY_MAINNET_CHECKLIST.md`, and `docs/TECHNICAL_REPORT.md` with real Testnet tx hashes & self-contained local SVG badges
- [x] Finalize Vercel (`apps/web/vercel.json`), Fly.io (`fly.*.toml` + `Dockerfile.services`, Managed Postgres), and GitHub Actions CI/CD (`.github/workflows/ci.yml`, `.github/workflows/cd.yml`) configurations
- [x] Publish `@kryptwarden/sdk` to npm via Trusted Publishing with provenance (`v0.1.1`)
- [x] Replace external badge URLs with crisp local SVG badges (`docs/assets/badges/*.svg`) and add GitHub Actions CI/CD + SEP-55 attestation workflows (`.github/workflows/ci.yml`, `.github/workflows/cd.yml`)
- [x] Upgrade all three `docs/assets/*.png` visuals to crisp 2x Retina AWS-style architectural diagrams (`system-architecture.png`, `policy-hold-engine.png`, `monorepo-build-design.png`)
- [x] Ship the developer portal (`apps/docs`, Fumadocs) for `developers.kryptwarden.xyz` with a judge quickstart, SDK / REST / contract reference and an interactive hero; link it from the landing page, dashboard and README

## Submission
- [x] Deploy `apps/docs` on Vercel (Root Directory `apps/docs`) and point `developers.kryptwarden.xyz` at it
- [x] Top up the facilitator account (`GAB2…R6W`) with Testnet XLM (holds ~9,999 XLM; no top-up needed)
- [ ] Set up uptime monitoring (Better Stack) for `/health` on `pay.`, `api.` and `demo-apis.kryptwarden.xyz`
- [x] Fill in the GitHub repo About: description, website, topics
- [ ] Record the 3-minute demo video
- [ ] Pitch deck for exhibition day (problem, solution, Stellar integration depth, live demo, traction, scalability and business model, roadmap, team)
- [ ] Rehearse the exhibition-day pitch, with the demo video as a backup if the live demo fails
- [ ] Submit to the Stellar Buildathon

## After the buildathon
- [ ] Optional: set `NEXT_PUBLIC_DOCS_URL` on the dashboard's Vercel project if the portal ever moves (defaults to `https://developers.kryptwarden.xyz`)
- [ ] Enable Dependabot for npm, Cargo and GitHub Actions
- [ ] Before making the repo private: drop `--provenance` from the `publish-sdk` job (npm provenance needs a public repo)
- [ ] Phase 2a: WebAuthn `secp256r1` passkey owner signers + OpenZeppelin Relayer channel accounts
- [ ] Work through `docs/SECURITY_MAINNET_CHECKLIST.md` before any Mainnet deployment
