# Lumi landing + payment API

Static marketing site (`index.html` + `styles.css` + `sample.vrm`) plus serverless API for USDT payments with on-chain verification. Deploys as a single Vercel project.

## Endpoints (Vercel Edge Functions)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/` | Marketing site + USDT payment modal |
| `GET` | `/api/health` | Liveness ping |
| `GET` | `/api/checkout?plan=pro\|dlc` | Legacy redirect → `/?pay=pro` or `/?pay=dlc` |
| `POST` | `/api/verify-payment` | Verify USDT tx on TRON or Ethereum, issue license |
| `GET` | `/api/verify-license?key=...` | Desktop app checks Pro/DLC license validity |
| `GET` | `/api/recover-license?email=...` | Re-send license email (Resend) |

## USDT payment flow

1. User opens `/?pay=pro` or clicks **Pay with USDT** on the pricing card.
2. Sends **exactly** $7 (Pro) or $9 (DLC) USDT to:
   - **TRC-20:** `TV1EBHTyvpP98jZGerz6sRmZvipn15LqDA`
   - **ERC-20:** `0x9339686861079c781e0249ee64a509F893E2367c`
3. Pastes tx hash → `/api/verify-payment` checks on-chain (last 24h, correct amount/recipient).
4. Signed license key returned instantly; optional email via Resend.

## Deploy

```bash
cd landing
vercel link
vercel deploy --prod
```

### Environment variables (Vercel dashboard)

| Name | Value |
|---|---|
| `LICENSE_SIGNING_SECRET` | random 64-char hex (`openssl rand -hex 32`) |
| `RESEND_API_KEY` | optional — resend.com API key |
| `LICENSE_FROM_EMAIL` | optional — defaults to `ernestkostevich@gmail.com` (verify in Resend) |
| `ETH_RPC_URL` | optional — defaults to `https://eth.llamarpc.com` |

### KV storage

Vercel dashboard → Storage → KV (or Upstash Redis via Marketplace). Used to prevent tx-hash reuse and store licenses.

## Local dev

```bash
pnpm landing          # static site on :4173 (from repo root)
cd landing && vercel dev   # API routes locally
```