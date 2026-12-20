# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.3.0] - 2026-12-20

### Added
- `GET /livez` and `GET /readyz`. `/readyz` checks the database and answers 503 once shutdown starts. `/api/health` is unchanged.
- Structured JSON logs on stdout (pino) with a request id on every line and response (`X-Request-Id`, accepted from the client when well formed). Passwords, tokens, cookies, authorization and signature headers are redacted, and query strings and bodies are never logged. Startup, shutdown, rejected webhooks and rate-limit hits are logged.
- Settings for the webhook signing secret and tolerance, proxy count, CORS origins, log level and rate limits; see the README and `server/.env.example`.
- An error summary ("There is a problem") on the webhook form and the workspace forms. It takes focus, links to each field, keeps what was typed, and puts "Error: " in front of the page title.
- After the first successful save the workspace asks the browser for persistent storage and says whether it was granted.

### Changed
- API errors are `application/problem+json` with `type`, `title`, `status`, `detail` and `instance`. The `success` and `error` fields are still there, and the dashboard reads either form.
- JSON bodies are limited to 16 KiB (413 above, 415 for another content type). Unknown body fields, over-long values and query parameters on routes that take none are rejected with 400. `amount_cents` on the simulator must be a whole number.
- Cross-origin browser access is off unless `CORS_ORIGINS` lists the origin. It used to allow every origin.
- Event ingestion and the webhook route are rate limited per client, answering 429 with `Retry-After`.
- The SQLite connection now sets synchronous mode and the schema is versioned with `user_version`, so older databases are upgraded in order on start.
- The container runs as the `node` user, keeps its database in `/app/data` and checks `/livez`.
- The webhook form validates in the page instead of the browser's own pop-up, and still allows whole euros from 1 to 5000.

### Fixed
- Funnel events for a customer that does not exist return 404 instead of a server error.
- A save that fails because browser storage is full or unavailable keeps the data on screen as unsaved and tells you to export a backup and free space. A blocked database says to close other CraftFunnel tabs.
- Focus no longer falls to the page after a save disables the button you pressed, and it returns to the customer row when the profile drawer closes.
- An error link that points into the collapsed steps section opens it first.
- The dashboard no longer fails with a JSON syntax error when a proxy answers with an HTML page.
- Webhook events are applied in one transaction, so a failure part-way leaves no ledger entry and the retry of the same event id succeeds.

### Security
- `POST /api/payments/webhook` verifies the `Stripe-Signature` header against the raw request body with a constant-time comparison and rejects timestamps outside the tolerance. It had no signature check before. With no `STRIPE_WEBHOOK_SECRET` set it answers 503. The raw body parser is on this route only, with its own 256 KiB limit; the payload and the secret are never logged.
- Security headers on every response: a CSP matching the Pages build policy, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, no `X-Powered-By`; API responses are `no-store`.
- 500 responses carry a generic body; stack traces, SQL and file paths stay in the log, and rejected request bodies are not echoed.
- `trust proxy` is a hop count from `TRUST_PROXY`, never `true`.
- SIGTERM and SIGINT stop accepting connections, close idle ones and the database, and force an exit after 10 seconds.

## [1.2.0] - 2026-12-12

### Added
- The local experiment result says in words whether the observed difference meets the 5% significance threshold, next to the z-score, p-value and interval, and notes that the test does not establish the size of a future effect.
- When the local experiment has too few conversions or nonconversions for the normal approximation, the warning lists each variant's current conversion and nonconversion counts, so it is clear which side is short.
- The same warning says how many more conversions and nonconversions each variant still needs among new visitors before the calculation runs, and notes that these counts are a minimum for the calculation, not a point at which to stop the experiment.
- Export offers a zero-net IDs CSV with the same columns and formula protection as the discrepancy CSV.

### Fixed
- An experiment with enough visitors on both variants whose difference does not reach significance is labelled "No clear difference" instead of "Gathering traffic". "Gathering traffic" now only appears while a variant is still below the minimum sample size.
- Payment and order imports read amounts written with a decimal comma (12,50) in semicolon- and tab-delimited files, which were rejected before. The amount column decides the separator: rows written the other way or with digit grouping such as 1.250,00 are skipped and listed, and the import report says the file was read with a decimal comma. Amounts are stored as 12.5, so backups and discrepancy exports do not change. A quoted 12,50 in a comma-delimited file is skipped with a message that names the cause.
- Experiment significance is decided on the unrounded z-score, so a result whose z-score only rounds up to 1.96 is no longer marked significant, and its confidence is shown below 95%.
- Interval bounds that are not zero but smaller than 0.005 percentage points are shown as plain decimals with two significant digits (for example 0.0001) instead of 0.00. The difference between the two variants uses the same format, so a tiny nonzero lift no longer reads as 0.00.
- Conversion rates below 0.05% that are not zero keep their leading significant digit (A 0.001% · B 0.002%) instead of both showing 0.0%.
- Reconciliation no longer reports an ID that appears in one file only as a missing payment or order when its rows net to zero in every currency, such as a charge with its full refund or an order with its cancellation. These IDs are listed in their own table on the Billing view and are counted neither as discrepancies nor as matches. Repeated identical rows on them are still flagged as duplicates.

## [1.1.2] - 2026-11-14

### Fixed
- Funnel steps that share a timestamp are no longer dropped: events with equal timestamps are ordered by their row in the file, and a note appears when every timestamp is a date.
- The timestamp parser also accepts fractional seconds of 1 to 9 digits, offsets written as +00, +0200 and +02:00, times without seconds, and Unix epoch seconds or milliseconds. Ambiguous formats such as 01/02/2024 are still rejected, and the message lists what is accepted.
- Imports skip bad rows instead of rejecting the whole file, report how many rows were imported and skipped with the first reasons and real file line numbers, and fail only when no row is valid or more than half are not.
- Reconciliation sums amounts per ID and currency on each side and compares net totals, so a charge plus a refund or split payments net out. Exact repeated rows are reported separately as duplicates.
- The currency column is optional with a default currency, ID matching ignores case by default, and comma, semicolon or tab delimiters are detected from the header.
- P-values below 0.0001 are shown as "p < 0.0001" instead of 0.0000, and negative amounts in the discrepancy CSV are written as numbers instead of text with a leading apostrophe.
- Importing a workspace backup now asks for confirmation and states how many rows will be replaced.
- A new version of the offline app reaches users: pages load from the network first with the cached copy as the offline fallback, the update is precached without the HTTP cache, and a "A new version is ready." notice offers a Reload button.
- Downloaded files keep their link alive for one second before it is released.
- A browser storage message named the wrong app.

## [1.1.1] - 2026-11-12

### Fixed
- Keyboard focus stays inside the import dialog while a file is being parsed. Tab and Shift+Tab keep working after a validation error, and Escape returns focus to the Import file button once processing has finished.

## [1.1.0] - 2026-10-31

### Added
- Your workspace: analyze your own event, experiment and payment files in the browser. Import an events CSV and define ordered steps for conversion and drop-off by UTC entry cohort, compare two conversion rates with a z-test, a 95% interval and a sample-size planner, and match payment or Stripe balance exports to orders by mapped ID, exact decimal amount and currency, with a discrepancy CSV export.
- The workspace is saved in this browser, can be exported and imported as versioned JSON, and the app works offline after the first visit.
- A test that checks every scrollable table wrapper is a labelled, focusable region.
- Automated accessibility checks (WCAG 2 A and AA, using axe) for the funnel view, the Experiments, Billing and Customers tabs, and the customer drawer. Color contrast is verified separately because jsdom cannot compute colors.

### Fixed
- The payment ledger, customers and customer drawer tables can now be scrolled sideways with the keyboard on narrow screens, with a visible focus outline.

### Changed
- New visual identity: pure white pages with a single raspberry accent, Red Hat Display, Red Hat Text and Azeret Mono type, and 12px rounded bars and controls.
- The acquisition funnel is now the hero of the page, drawn as full-width stage bars with a drop-off chip between stages. The key metrics are one line of large numerals above it instead of a strip.
- Experiments, Billing and Customers moved into underline tabs below the funnel. The webhook form is a single row above the payment ledger, and experiment variants show a small conversion-rate bar.
- Every control is at least 44px tall at phone width, including the demo bar links and the refresh checkbox.

## [1.0.0] - 2026-09-15

### Added
- Express API modeling an acquisition funnel, deterministic hash-based A/B experiment allocation, and Stripe-style webhook reconciliation with a payment ledger, backed by Node's native SQLite (`node:sqlite`, WAL mode).
- React 19 dashboard: a flat funnel visualizer, a dense A/B experiment list with a live variant-bucket tester, a webhook simulator, a payment ledger table, and a customer lifecycle drawer, in a light-paper, single-accent visual style with self-hosted Sora/Geist/Geist Mono fonts and `lucide-react` icons.
- In-browser demo mode for GitHub Pages: the same funnel and experiment math (`shared/`) runs against fixed seed data with no backend, with a banner explaining that and a "Reset demo data" control.
- Docker image (multi-stage build) and a Compose file; the API container also serves the built dashboard.
- CI workflow (Node 22.x/24.x matrix: lint, test, build, and the GitHub Pages build; plus a Docker build) and a GitHub Pages deployment workflow.
- Server tests for every route and its edge cases, pure-logic unit tests for the shared funnel and significance math, and client tests including a dedicated demo-adapter suite.

### Fixed
- The significance test's reported confidence used a one-tailed distribution while the "statistically significant" flag used a two-tailed threshold, so a result could flip to significant a couple of points before its own confidence figure reached 95%.
- An empty funnel, or a growth-metrics query with no visits, divided by a denominator quietly substituted with 1, producing a percentage instead of correctly reporting no data.
- A Stripe webhook naming no resolvable customer was attributed to an arbitrary existing customer instead of being left unhandled.
- A webhook amount of exactly 0 was treated as missing and silently replaced with the default of 9900 cents.
- The compiled server's `start` script and the Docker image's entry point pointed at `server/dist/index.js`, which never existed after a real build (the actual output is `server/dist/server/src/index.js`); both crashed immediately after `npm run build`.
- The API container never served the built client, despite the README and Compose file describing one unified container.
- Error responses sent the raw error message to the client, which could leak internal detail; unexpected errors now log server-side and return a generic message.
- Funnel stage, experiment, and webhook request bodies were not validated against known values.
- `.gitignore`'s database patterns were anchored to the repo root, so they never actually matched the server's real `server/data/craftfunnel.db` path.
- `server/package.json` and `client/package.json` were missing the `repository`, `homepage`, and `bugs` fields already present at the root.
