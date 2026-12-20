# CraftFunnel

## Use it with your own data

On the hosted app, select **Your workspace**, then **Import file**. Files stay in this browser: no account, API key, upload, or requests to other hosts. The Pages build enforces a same-origin Content Security Policy, includes a scoped manifest, and caches the app and fonts for offline use after the first successful visit. Pages load from the network first and fall back to the cache when offline; when a new version is waiting, the app shows a Reload button instead of reloading by itself, so unsaved input is not lost. Install it through your browser's app menu when available.

- **Events CSV:** `user_id,event,timestamp`. Define 2 to 10 ordered event names. Counts represent unique users who complete steps in time order. A user's first entry sets their UTC day or month cohort; later steps may finish in a later period. Repeated events do not add users. Events with the same timestamp are ordered by their row in the file, so a later row can complete the next step; the app shows a note when every timestamp is a date. Accepted timestamps: `YYYY-MM-DD`; date and time with a space or `T`, optional seconds and 1 to 9 fraction digits, in UTC or with `Z`, `+02:00`, `+0200`, or `+02`; Unix epoch seconds or milliseconds (10 or 13 digits). Ambiguous slash dates are rejected. Comma, semicolon, and tab delimiters are detected from the header. Rows with problems are skipped and reported with their file line numbers; a file is rejected only when no row is valid or more than half are not.
- **Experiments:** enter independent visitor and conversion counts for a two-sided pooled two-proportion z-test and an unpooled 95% Wald interval for B minus A. Inference is hidden when either variant has fewer than 10 conversions or nonconversions. A sentence under the numbers says whether the difference meets the 5% significance threshold. The sample planner assumes equal allocation, 5% significance, 80% power, and an absolute positive lift in percentage points. Avoid repeated peeking or overlapping samples. The original deterministic SHA-256 assignment remains a seeded example.
- **Payments and orders CSV:** map the exact ID and amount header names on each import, plus optional currency and date columns (enter a default currency when the file has no currency column). Payments often use `id`, `Amount`, and `Currency`. For an [itemized Stripe balance report](https://docs.stripe.com/reports/balance), use a shared identifier such as `charge_id` on both files and `gross` plus `currency` for settlement amounts. Amounts must be plain decimals in major currency units; convert minor-unit API amounts first. Semicolon- and tab-delimited files may use a decimal comma (`12,50`) when most of the amount column does; rows written the other way, or with digit grouping such as `1.250,00`, are skipped and listed. Comma-delimited files always use a decimal point. Amounts are summed per ID and currency on each side and the net totals are compared, so a charge plus a refund, or split payments, net out. Matching uses exact decimal values without floating-point rounding. IDs match ignoring case and surrounding spaces unless you turn that off. Exact repeated rows (same ID, amount, currency, and date) are listed separately as duplicates. Missing and mismatched rows keep their source line numbers. An ID found in one file only whose rows net to zero in every currency (a charge and its full refund, or an order and its cancellation) is listed in its own table instead of as a missing payment or order, and is not counted as a discrepancy or a match. Fees, payouts, and foreign-exchange differences require review.

Use **Export** to download the complete versioned workspace JSON, a discrepancy CSV, or a CSV of the one-sided IDs that net to zero (same columns). JSON includes event data, ordered steps, both payment datasets, and experiment settings; import it to resume in another browser. Discrepancy exports quote fields, include numeric net columns, and prefix spreadsheet formula-leading text with an apostrophe; plain numbers, including negative ones, stay numeric. Synthetic examples are in [`fixtures/`](fixtures/), including BOM, commas, quotes, multiple date formats, and a semicolon payments file with decimal commas. Importing a dataset replaces that dataset only; a workspace backup replaces everything after validation and your confirmation. Limits: 32 MiB per file and combined workspace, 100000 rows per dataset, 200 CSV columns. Files of at least 1 MiB parse in a worker. The table shows at most 500 discrepancies; CSV includes all of them.

Browser storage is unencrypted and may be cleared or evicted. Keep a backup. Sample reset cannot change your workspace. Concurrent tabs use revision checks so a stale tab must reload before saving. This is a local file analyzer; it does not collect live events, assign production traffic, or connect to a payment account.

CraftFunnel models a SaaS acquisition funnel end to end: it tracks customers through five lifecycle stages, runs deterministic A/B experiments with a two-proportion significance test, and reconciles Stripe-shaped payment webhooks into a ledger. It ships with a React dashboard for exploring the funnel, testing experiment variant assignment, and firing simulated webhooks by hand.

[![CI](https://github.com/Taan1el/craftfunnel/actions/workflows/ci.yml/badge.svg)](https://github.com/Taan1el/craftfunnel/actions/workflows/ci.yml)
[![Pages](https://github.com/Taan1el/craftfunnel/actions/workflows/pages.yml/badge.svg)](https://github.com/Taan1el/craftfunnel/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live demo:** https://taan1el.github.io/craftfunnel/

The demo runs entirely in your browser: the same funnel and experiment math the server uses runs against fixed seed data instead of a real API, so it works with no backend. It resets to the seed data on every reload.

## Screenshots

![Funnel and A/B experiment dashboard](docs/screenshots/01-dashboard.png)

The dashboard is a growth chart room on pure white: one line of large numerals (MRR, active subscribers, conversion, ARPU)
sits above the acquisition funnel, which fills the first screen as full-width stage bars with the real count, conversion
rate and a drop-off chip between stages. Experiments, Billing and Customers are underline tabs below the funnel. More
screenshots: [Stripe webhook simulator and ledger](docs/screenshots/02-billing.png),
[customer directory](docs/screenshots/03-customers.png), [phone width](docs/screenshots/04-dashboard-mobile.png).

## Features

- **Acquisition funnel tracking**: five lifecycle stages (`visited` → `onboarded` → `activated` → `trial_started` → `converted_paid`), with per-stage conversion-from-first and drop-off-from-previous rates, and the highest-drop-off stage flagged as the priority experiment target.
- **Deterministic A/B experiment allocation**: a user is assigned to a variant by `SHA256(userId + ":" + experimentKey) mod 100` walked against the experiment's variant weights, so the same user always lands in the same variant without a database lookup, and the allocation is still recorded for conversion attribution.
- **Statistical significance**: a two-proportion Z-test between an experiment's control and treatment variant, reported once both have at least 10 visitors. The "statistically significant" flag and the confidence percentage use the same two-tailed 95% threshold (`|z| >= 1.96`), so they never disagree with each other.
- **Stripe-shaped webhook reconciliation**: `payment_intent.succeeded`, `invoice.payment_failed`, and `charge.refunded` events are recorded to a payment ledger, update customer MRR and status, and are deduplicated by event id so a retried webhook cannot double-charge. `POST /api/payments/webhook` verifies the `Stripe-Signature` header against the raw request body and your signing secret, refuses events whose timestamp is more than five minutes off, and applies each event in one database transaction. The dashboard simulator uses a separate route that does not need a signature. Nothing here connects to a Stripe account.
- **Customer lifecycle inspector**: a per-customer drawer showing assigned experiment variants, funnel event history, and ledger transactions.
- **In-browser demo mode**: the GitHub Pages build reuses the exact funnel and experiment logic from `shared/` against fixed seed data, so it behaves like the real API with no backend.

## Getting started

### Prerequisites
- Node.js 22.5 or newer (built and tested on Node.js 24.14.1; `node:sqlite` needs 22.5+)
- npm 10 or newer (tested on npm 11.11.0)

### Install
```bash
git clone https://github.com/Taan1el/craftfunnel.git
cd craftfunnel
npm install
```

### Run
```bash
npm run dev
```
This starts the Express API on port 4000. Run the client in a second terminal:
```bash
npm run dev:client
```
Open **http://localhost:5173**.

### Environment variables

| Variable | Used by | Default | Purpose |
|---|---|---|---|
| `PORT` | server | `4000` | Port the Express API listens on. See `server/.env.example`. |
| `DB_PATH` | server | `./data/craftfunnel.db` | SQLite database file path. Use `:memory:` for a throwaway database (what the test suite uses). |
| `STRIPE_WEBHOOK_SECRET` | server | none | Signing secret (`whsec_...`) of the Stripe webhook endpoint. Without it `POST /api/payments/webhook` answers 503 to every request. |
| `STRIPE_WEBHOOK_TOLERANCE_SECONDS` | server | `300` | How far a webhook timestamp may differ from the server clock. |
| `TRUST_PROXY` | server | `0` | Number of reverse proxies in front of the server (0 to 10). Set it to the real count so rate limits see client addresses; it is a hop count and never `true`. |
| `CORS_ORIGINS` | server | empty | Comma-separated browser origins allowed to call the API, such as `https://app.example.com`. Empty turns CORS off; a request's `Origin` is never reflected. |
| `LOG_LEVEL` | server | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Logs are JSON lines on stdout, silent under test. |
| `RATE_LIMIT_INGEST_PER_MINUTE` | server | `120` | Requests per minute per client on `/api/funnel/track`, `/api/experiments/evaluate`, `/api/experiments/convert` and `/api/payments/simulate`. `0` turns it off. |
| `RATE_LIMIT_WEBHOOK_PER_MINUTE` | server | `300` | Requests per minute per client on `/api/payments/webhook`. `0` turns it off. |
| `VITE_API_TARGET` | client (dev only) | `http://localhost:4000` | Where the Vite dev server proxies `/api` requests, for when the server runs on a different port. See `client/.env.example`. |

## Scripts

Run from the repo root unless noted otherwise.

| Script | What it does |
|---|---|
| `npm run dev` | Runs the Express server (`tsx watch`) |
| `npm run dev:client` | Runs the Vite dev server |
| `npm run build` | Builds the server, then the client, for production |
| `npm run build:pages` | Builds the client in demo mode (`client/dist`), for GitHub Pages |
| `npm test` | Runs the server test suite, then the client test suite |
| `npm run lint` | Typechecks the server, then the client (`tsc --noEmit`) |

## How it works

`shared/` holds the funnel and experiment math used by both the server and the browser demo: `funnel-logic.ts` (stage list, drop-off and conversion-rate calculation), `experiment-logic.ts` (deterministic variant allocation and the two-proportion significance test), `sha256.ts` (a dependency-free SHA-256 implementation so the browser demo hashes identically to Node's `crypto` module), and `format.ts` (shared rounding helpers). Neither the server's SQLite repositories nor the browser demo's in-memory store is part of `shared/`, since each reads from a different data source; both compute their final numbers by calling the same functions.

```mermaid
graph TD
    subgraph Shared["shared/ (plain TypeScript, no Node-only APIs)"]
        FunnelLogic["funnel-logic.ts"]
        ExpLogic["experiment-logic.ts"]
        Sha256["sha256.ts"]
    end

    subgraph ServerBox["server/ (Express)"]
        API["REST API, /api/*"]
        Repos["Repositories"]
        DB["node:sqlite (WAL)"]
    end

    subgraph ClientBox["client/ (React 19 + Vite)"]
        UI["Dashboard"]
        Switch["services/index.ts"]
        RealApi["services/api.ts"]
        DemoApi["services/demoApi.ts"]
    end

    API --> Repos --> DB
    Repos --> FunnelLogic
    Repos --> ExpLogic

    UI --> Switch
    Switch -->|VITE_DEMO_MODE=false| RealApi
    Switch -->|VITE_DEMO_MODE=true| DemoApi
    RealApi -->|HTTP fetch| API
    DemoApi --> FunnelLogic
    DemoApi --> ExpLogic
```

### Project layout

```
craftfunnel/
  client/                 React 19 + Vite dashboard
    src/components/       Header, StatsBar, FunnelVisualizer, ExperimentCards, WebhookSimulator, LedgerTable, CustomerDrawer, DemoBanner
    src/services/         api.ts (real), demoApi.ts (browser demo), demoData.ts (seed data), index.ts (the switch)
  server/                 Express API
    src/app.ts            Express app: headers, logging, rate limits, body parsing, API mount, static client build
    src/lib/              Config, logger, problem responses, validation, Stripe signature check, shutdown
    src/db/                SQLite schema, connection, and dev seed data
    src/controllers/      Request validation and response shaping
    src/services/         Business logic
    src/repositories/     SQL queries
    src/routes/            Route table
  shared/                 Funnel and experiment math used by both the server and the browser demo
  docs/adr/               Architecture decision records
  docs/screenshots/       README screenshots
```

## API reference

All routes are mounted under `/api`. Successful responses are `{ "success": true, "data": ... }` except `/api/health` (no wrapper) and the two payment endpoints below (which return `reconciled`/`duplicate`/`ledger` fields alongside `success`, no `data`). Checked against `server/src/routes/*.ts` and `server/src/controllers/*.ts`.

Errors are `application/problem+json` ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html)) with `type`, `title`, `status`, `detail` and an `instance` that names the request id, and they keep the earlier `success: false` and `error` fields. A 500 never carries a stack trace, SQL or a file path; those stay in the log.

- JSON routes take `application/json` bodies of at most 16 KiB (415 for another content type, 413 above the limit). The webhook route reads a raw body of at most 256 KiB.
- Bodies, route parameters and query strings are checked against an allowlist: unknown body fields, over-long values and query parameters on routes that take none are rejected with 400.
- Every response carries an `X-Request-Id`; send your own `X-Request-Id` (8 to 64 letters, digits, dots, dashes or underscores) to have it echoed and logged. API responses are `Cache-Control: no-store`.
- Event ingestion and the webhook route are rate limited per client; past the limit the answer is 429 with a `Retry-After` header.
- `GET /livez` answers while the process is up. `GET /readyz` checks the database and answers 503 once shutdown starts. On SIGTERM or SIGINT the server reports not ready, stops accepting connections, closes idle ones, closes the database and exits, forcing the exit after 10 seconds. `/api/health` is kept as it was.
- The same headers the Pages build declares in its policy are sent as real headers (CSP, HSTS, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` that denies camera, microphone and geolocation, `Cross-Origin-Opener-Policy: same-origin`).

| Method | Path | Body | Response data | Errors |
|---|---|---|---|---|
| GET | `/api/health` | - | `{ status, service, uptime, timestamp }` | - |
| GET | `/livez`, `/readyz` | - | `{ status }` | `/readyz` 503 while shutting down or when the database does not answer |
| GET | `/api/payments/metrics` | - | `GrowthMetrics` | 500 |
| GET | `/api/experiments` | - | `Experiment[]` (with `z_score`, `confidence_percentage`, `is_significant`) | 500 |
| POST | `/api/experiments/evaluate` | `{ experiment_key, user_id }` | `{ variant, isNew }` | 400 missing/invalid fields, 404 unknown experiment |
| POST | `/api/experiments/convert` | `{ experiment_key, user_id }` | `{ converted }` (`false` for an unknown experiment or user, not an error) | 400 missing/invalid fields |
| GET | `/api/funnel/metrics` | - | `FunnelStepMetric[]` | 500 |
| POST | `/api/funnel/track` | `{ customer_id, stage, metadata? }` | (none, 201) | 400 missing fields or unknown stage, 404 unknown customer |
| POST | `/api/payments/webhook` | Raw Stripe event: `{ id, type, data: { object } }`, signed with a `Stripe-Signature` header | `{ reconciled, duplicate?, message?, ledger? }` | 400 bad signature or missing `id`/`type`, 413 over 256 KiB, 415 not JSON, 503 no signing secret configured |
| POST | `/api/payments/simulate` | `{ event_type?, customer_id, amount_cents?, idempotency_key? }` | `{ eventId, reconciled, duplicate, ledger }` | 400 missing `customer_id`, unsupported `event_type`, or `amount_cents` that is not a positive whole number |
| GET | `/api/payments/ledger` | - | `PaymentLedgerEntry[]` (newest 50) | 500 |
| GET | `/api/customers` | - | `Customer[]` | 500 |
| GET | `/api/customers/:id` | - | `Customer` | 404 not found |
| GET | `/api/customers/:id/timeline` | - | `{ events, allocations, ledger }` | 404 not found |

#### Stripe webhooks

Set `STRIPE_WEBHOOK_SECRET` to the signing secret of your endpoint. The route verifies HMAC-SHA256 over `<timestamp>.<raw body>` with a constant-time comparison, using the bytes exactly as received, so it keeps a raw body parser of its own while every other route uses the JSON parser. Neither the payload nor the secret is ever logged; a rejected signature is logged with its reason only. An event id is applied once: the ledger entry, the customer update, the funnel event and the processed marker are committed in one transaction, so a retry after a failure is applied cleanly and a duplicate is acknowledged without changing anything.

To try it locally, sign a body the way Stripe does and send it:

```bash
body='{"id":"evt_local_1","type":"payment_intent.succeeded","data":{"object":{"customer":"<customer id>","amount":9900}}}'
t=$(date +%s)
sig=$(printf '%s.%s' "$t" "$body" | openssl dgst -sha256 -hmac "$STRIPE_WEBHOOK_SECRET" | sed 's/^.* //')
curl -i -X POST http://localhost:4000/api/payments/webhook -H 'Content-Type: application/json' -H "Stripe-Signature: t=$t,v1=$sig" --data-binary "$body"
```

A webhook naming a `customer` id or `customer_email` that does not match an existing customer is left `unhandled` (200, `reconciled: false`) rather than attributed to an arbitrary customer.

Shapes (`GrowthMetrics`, `Experiment`, `Variant`, `FunnelStepMetric`, `Customer`, `PaymentLedgerEntry`) are defined in `shared/types.ts`.

## Testing

- **Funnel and experiment math** (`server/test/funnel-logic.test.ts`, `server/test/experiment-logic.test.ts`): drop-off and conversion-rate rounding, an empty funnel, deterministic allocation cross-checked against Node's own `crypto.createHash`, and significance edge cases (below minimum sample size, zero variance, the confidence/significance threshold agreeing with each other).
- **API** (`server/test/api.test.ts`, via `supertest`): the happy path for every route, input validation (400s), 404s, that an unresolvable webhook is not attributed to an arbitrary customer, and empty-state metrics with no seed data.
- **Error handling** (`server/test/error.middleware.test.ts`): a deliberate 4xx `HttpError`'s own message reaches the client as `application/problem+json`; anything else (including a 5xx `HttpError`) returns a generic message instead, and a rejected body is never echoed.
- **Hardening** (`server/test/hardening.test.ts`, `webhook.test.ts`, `validation.test.ts`, `logging.test.ts`, `database.test.ts`, `shutdown.test.ts`): response headers and the CSP, CORS, body limits, rate limits and proxy handling, signed and replayed webhooks, rollback on a failed step, allowlist validation, log redaction and request ids, SQLite settings and migrations from an unversioned database, and the shutdown sequence.
- **Client** (`client/src/test`, React Testing Library): dashboard rendering and tab switching, and the webhook simulator's empty state and client-side amount validation.
- **Demo adapter** (`client/src/test/demoApi.test.ts`): the seeded catalog, funnel and growth metrics, deterministic allocation and conversion, webhook reconciliation and idempotency, validation, and reset.
- **Accessibility** (`client/src/test/Accessibility.test.tsx`, `vitest-axe`): automated WCAG 2 A and AA checks on the funnel view, the Experiments, Billing and Customers tabs, and the customer drawer. jsdom cannot compute colors, so color contrast is checked outside the test suite.

Run everything with `npm test` (or `npm run test:server` / `npm run test:client` separately).

## Deployment

### Docker
```bash
docker compose up --build
```
Serves the built client and API together at **http://localhost:4000**. The container runs as the unprivileged `node` user, keeps the database in the `craftfunnel-data` volume, and its health check calls `/livez`. Pass the signing secret from your shell with `STRIPE_WEBHOOK_SECRET=whsec_... docker compose up`. Docker was not available while preparing this repository, so the image is only verified by the `docker` job in CI (`docker build`); if `docker compose up` does not work for you, please open an issue.

### GitHub Pages
`.github/workflows/pages.yml` runs `npm run build:pages` and publishes `client/dist` on every push to `master`. The deploy step is skipped while the repository is private and starts working once it is made public.

## Design notes and limitations

- There is no authentication on the API. Anyone who can reach it can read or write any funnel, experiment, or payment data. Do not expose this server to the public internet as-is.
- The Stripe webhook route verifies signatures and applies each event id once, but it does not connect to an actual Stripe account, and the "Fire Stripe Webhook" simulator (`/api/payments/simulate`) accepts whatever the form sends without a signature. Do not expose the simulator route to the public internet.
- Significance testing is a standard two-proportion Z-test with a fixed 10-visitors-per-variant floor. It does not correct for peeking at results repeatedly, multiple comparisons, or sample ratio mismatch.
- SQLite is a single file used by a single server process; this is not built for multiple server instances sharing one database.
- The GitHub Pages demo's state lives only in the browser tab's memory. It is not persisted to localStorage, so it resets on every reload, and it is never shared between visitors.
- This has not had a security review. Treat it as a model of funnel analytics, experiment allocation, and payment reconciliation, not as a production billing or experimentation system.

## Roadmap

- Optional API key or basic auth for the mutating endpoints.
- Persist the GitHub Pages demo's state to localStorage across reloads.
- Cohort-based funnel breakdowns (by acquisition channel or signup week) instead of one aggregate funnel.

## License

MIT, see [LICENSE](LICENSE).
