# KryptWarden — Workspace Agent Rules (`AGENTS.md`)

## 1. Mandatory Git Permission Rule (STRICT — NO EXCEPTIONS)

- **NEVER run any mutating Git commands** (`git init`, `git add`, `git commit`, `git branch`, `git checkout`, `git merge`, `git rebase`, `git reset`, `git tag`, `git stash`, `git push`, etc.) **without explicit permission from the user first.**
- Even if a product brief, skill, or task checklist mentions committing after green tests, **always ask the user before staging or committing anything.**
- Read-only inspection commands (such as `git status` or `git diff`) are acceptable only when diagnosing state, never to prepare unrequested commits.

## 2. Session Checkpoint & Secret Hygiene

- Keep `RESUME.md` and `**/RESUME.md` listed in `.gitignore` so local session checkpoints are never staged or pushed.
- Never place private keys, `.env` secrets, or bearer tokens in source files, logs, or committed manifests (`deployments/*.json` must contain public addresses and transaction hashes only).
- Maintain `RESUME.md` and `todo.md` at the end of major milestones or deployments.

## 3. Architecture & Security Invariants

- **On-chain authority only:** Only `contracts/kryptwarden-wallet` (`__check_auth`) decides or moves USDC. Off-chain services (`packages/facilitator`, `packages/indexer`, `apps/web`) may only sponsor gas after simulation, index events, or notify.
- **Zero-fork facilitator invariant:** Keep `__check_auth` free of custom contract events so unmodified `@x402/stellar` facilitators verify and settle transfers cleanly.
- **Test-first contract changes:** Any modification to `contracts/kryptwarden-wallet` or `contracts/kryptwarden-factory` must pass `pnpm test:contracts` and `pnpm lint:contracts` with zero warnings.
