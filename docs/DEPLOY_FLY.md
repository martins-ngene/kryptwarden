# Deploying the KryptWarden backend to Fly.io

The web dashboard and the developer portal (`apps/docs`) stay on **Vercel**. The three backend services and the database run on **Fly.io**:

| Fly app | Package | Port | Needs a secret |
|---|---|---|---|
| `kryptwarden-facilitator` | `@kryptwarden/facilitator` | 4020 | `FACILITATOR_SIGNER_SECRET` |
| `kryptwarden-indexer` | `@kryptwarden/indexer` | 4022 | `DATABASE_URL` (set by `fly mpg attach`) |
| `kryptwarden-demo-apis` | `@kryptwarden/demo-apis` | 4021 | none |
| Managed Postgres (Basic, `fra`) | used by the indexer | | |

All three apps build from one image recipe, `Dockerfile.services`, selected by the `PKG` build arg in each `fly.<service>.toml`.
Each app runs **one always-on `shared-cpu-1x` / 256 MB machine in Frankfurt (`fra`)**, which fits the Legacy Hobby plan's free allowance of three such machines.
Public, non-secret settings (contract IDs, seller and agent public keys, CORS origins) live in the `[env]` block of each `fly.*.toml`. Secrets never go in these files.

> Keep the account on the **Legacy Hobby plan**. Switching to Pay As You Go gives up the free machine allowance.

---

## 1. One-time setup on your machine

```bash
# Install flyctl (macOS)
brew install flyctl

fly auth login
fly orgs list            # note your org slug (often "personal")
```

## 2. Create the three apps

App names are global on Fly. If one is taken, pick another and change `app = "…"` in the matching `fly.*.toml` (and `FACILITATOR_URL` in `fly.demo-apis.toml` if you rename the facilitator).

```bash
fly apps create kryptwarden-facilitator --org personal
fly apps create kryptwarden-indexer     --org personal
fly apps create kryptwarden-demo-apis   --org personal
```

## 3. Create the database and attach it to the indexer

Do this **before** the indexer's first deploy. Without `DATABASE_URL` the indexer falls back to an in-memory database that needs more than 256 MB and loses its data on every restart.

```bash
fly mpg create
#   Organization: personal
#   Region:       fra (Frankfurt)
#   Plan:         Basic
#   Volume size:  10 GB is plenty for Testnet

fly mpg list                                   # copy the cluster ID
fly mpg attach <CLUSTER_ID> -a kryptwarden-indexer
```

`fly mpg attach` stores the pooled connection string as the `DATABASE_URL` secret on the indexer app. The indexer creates its tables on startup.

## 4. Set the facilitator's signing key

This reads the key from your local `.env` so it is never typed, pasted, or committed:

```bash
fly secrets set --stage -a kryptwarden-facilitator \
  FACILITATOR_SIGNER_SECRET="$(grep '^FACILITATOR_SIGNER_SECRET=' .env | cut -d= -f2- | tr -d '"')"
```

`--stage` saves it for the next deploy instead of restarting a machine that does not exist yet.
Keep the facilitator account funded with Testnet XLM; it pays the fees for sponsored holds.

## 5. First deploy (from the repo root)

```bash
fly deploy --config fly.facilitator.toml --ha=false
fly deploy --config fly.indexer.toml     --ha=false
fly deploy --config fly.demo-apis.toml   --ha=false
```

`--ha=false` is important: it keeps **one** machine per app (inside the free allowance), and it stops the indexer's background poller from running twice.

Check them:

```bash
curl https://kryptwarden-facilitator.fly.dev/health
curl https://kryptwarden-indexer.fly.dev/health
curl https://kryptwarden-demo-apis.fly.dev/health     # "sellersConfigured": true
fly status -a kryptwarden-indexer                     # exactly one machine, "started"
```

## 6. Automatic deploys from GitHub

```bash
fly tokens create org -o personal -x 8760h     # one token that can deploy all three apps
```

Add it in GitHub → repo **Settings → Secrets and variables → Actions** as `FLY_API_TOKEN`.
From then on every push to `main` runs the verification gate in `.github/workflows/cd.yml`, then deploys the three apps with `flyctl deploy --remote-only --ha=false` (one job per service) and the dashboard to Vercel.

## 7. Point the dashboard at the new backend

In Vercel → Project → **Settings → Environment Variables** (Production), then redeploy:

```
NEXT_PUBLIC_FACILITATOR_URL = https://kryptwarden-facilitator.fly.dev
NEXT_PUBLIC_INDEXER_API_URL = https://kryptwarden-indexer.fly.dev
NEXT_PUBLIC_DEMO_APIS_URL   = https://kryptwarden-demo-apis.fly.dev
```

These are baked in at build time, so the redeploy is required.

## 8. Optional: custom domains

```bash
fly certs add pay.kryptwarden.xyz  -a kryptwarden-facilitator
fly certs add api.kryptwarden.xyz  -a kryptwarden-indexer
fly certs add demo-apis.kryptwarden.xyz -a kryptwarden-demo-apis
fly certs show pay.kryptwarden.xyz -a kryptwarden-facilitator   # shows the DNS records to add
```

Add the records at your DNS provider. Once `fly certs show` reports the certificate as issued, switch the three Vercel variables (and `FACILITATOR_URL` in `fly.demo-apis.toml`) to the custom domains.

---

## Day-to-day

| Task | Command |
|---|---|
| Live logs | `fly logs -a kryptwarden-indexer` |
| Machine status / restarts | `fly status -a <app>` |
| Roll back | `fly releases -a <app>` then `fly deploy --config fly.<service>.toml --image <previous image>` |
| Database shell | `fly mpg connect` |
| Rotate the facilitator key | `fly secrets set -a kryptwarden-facilitator FACILITATOR_SIGNER_SECRET=…` (restarts the app) |

**After a Testnet reset** (contracts wiped): run `node scripts/deploy-testnet.mjs`, copy the new contract IDs and public keys from `deployments/testnet.json` into the `[env]` blocks of the `fly.*.toml` files and into Vercel, re-set the facilitator secret if it changed, then push to `main`.

**Memory:** each service idles around 90–120 MB (measured locally), with `NODE_OPTIONS=--max-old-space-size=192` and 256 MB of swap as headroom. If `fly logs` ever shows an out-of-memory restart, raise that one app with `fly scale memory 512 -a <app>`; the extra memory is billed against your credit.
