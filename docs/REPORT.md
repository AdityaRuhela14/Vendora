# Vendora — Delivery Report

Date: 2026-12-29 · Environment: Windows, Node v26.14.0, npm workspaces, local MongoDB 9.x single-node replica set `rs0` on `127.0.0.1:27018`, local Redis 8.12.2 on `127.0.0.1:6379`.

This report separates what was **actually executed and observed** from what was only authored, and lists the external integrations that could not be exercised without credentials or a Docker daemon.

---

## 1. Result summary

| Area | Command | Result |
| --- | --- | --- |
| Backend unit + integration + security + acceptance | `npm test` (Vitest 5 + Supertest) | **PASS — 10 files, 119 tests, 0 failed** (~87 s) |
| Frontend lint | `npm run lint` (ESLint 10, `--max-warnings=0`) | **PASS — 0 errors, 0 warnings** |
| Frontend production build | `npm run build` (Vite 8) | **PASS — built in ~4 s** (main JS 1,355.76 kB / 379.72 kB gzip) |
| End-to-end browser flows | `npm run test:e2e` (Playwright 1.66, Chromium, 1 worker) | **PASS — 8 tests, 0 failed** (1.5 m) |
| Seed + index sync (dev DB `vendora`) | `npm run seed`, `npm run indexes` | **PASS — 8 categories, 4 approved + 1 pending vendors, 17 products / 27 SKUs, 3 coupons; 126 indexes across 21 collections** |
| Manual browser smoke (all routes for public/customer/vendor/admin) | ad-hoc Playwright script (deleted) | **PASS** — screenshots of vendor product editor and admin dashboard reviewed |
| Docker images / Compose stack | `docker compose up --build` | **NOT EXECUTED — no Docker daemon in this environment** |
| GitHub Actions workflow | `.github/workflows/ci.yml` | **NOT EXECUTED — authored only** |
| Razorpay sandbox/live | — | **NOT VERIFIED — no credentials; mock test driver used instead** |
| Cloudinary uploads | — | **NOT VERIFIED — no credentials; local storage driver exercised** |
| SMTP email delivery | — | **NOT VERIFIED — no credentials; emails are logged when SMTP is unset** |

No test was claimed as passing without being run. Every "not executed" item is configuration that is committed but untested end to end.

---

## 2. Backend test suites (executed)

Command: `npm test` from the repository root. The suites run against `vendora_test` on the replica set (`rs0`) and Redis DB 1; the only substituted component is the payment provider, enabled through the gated `PAYMENT_TEST_DRIVER=mock` (refused when `NODE_ENV=production`).

| File | Tests | Focus |
| --- | --- | --- |
| `backend/tests/unit/pricing.test.js` | 28 | Integer-paise pricing, largest-remainder discount split, GST, per-vendor shipping, commission/payout, coupon rules |
| `backend/tests/integration/auth.test.js` | 9 | Register / login / logout / me, cookies, CSRF issuance, profile, password change |
| `backend/tests/integration/catalog.test.js` | 8 | Visibility rules, filters, sorting, pagination, live available stock, public reviews |
| `backend/tests/integration/cart.test.js` | 8 | Customer-only access, add/merge/update/remove/clear, stock checks, quote, preview |
| `backend/tests/integration/vendor.test.js` | 7 | Vendor application lifecycle, approval → role flip, product/SKU CRUD, moderation, isolation |
| `backend/tests/integration/admin.test.js` | 9 | Admin RBAC on every endpoint, vendor approve/reject/suspend/reinstate, moderation, categories, coupons, users, settings, audit |
| `backend/tests/security/security.test.js` | 8 | Headers, CORS allow-list, CSRF vs Bearer, IDOR across resources, upload validation, webhook signature, customer payload redaction |
| `backend/tests/acceptance/checkout.test.js` | 20 | Checkout, reservations, payments, races, idempotency, expiry, late capture, ownership, coupons |
| `backend/tests/acceptance/webhooks.test.js` | 11 | Signature-before-write, duplicate/simultaneous delivery, retryable failures, event handling, late capture |
| `backend/tests/acceptance/refunds.test.js` | 11 | Refund eligibility bounds, idempotent approvals, cross-vendor fulfilment block, disputes, reviews/moderation |
| **Total** | **119** | **All passed** |

One real defect was found and fixed during verification: `backend/src/app.js` exported the app **factory** as its default export while `server.js` passed the default import to `http.createServer`, which made the HTTP server hang every request. It now exports `createApp()`; the full suite and the browser flows were re-run afterwards.

### Critical acceptance cases

| Requirement | Where it is proven | Observed |
| --- | --- | --- |
| Final-unit race → exactly one succeeds; stock never negative | `acceptance/checkout.test.js` (concurrent buyers on the last unit; conditional `findOneAndUpdate` with `$expr` on `stock - reserved` inside a transaction) | Passed |
| Repeated checkout → no duplicate order | `acceptance/checkout.test.js` (`{ customer, idempotencyKey }` unique index + pre-insert lookup; conflicting reuse rejected) | Passed |
| Repeated webhooks → no duplicate processing | `acceptance/webhooks.test.js` (sequential duplicates + simultaneous burst on unique `WebhookEvent.eventId`) | Passed |
| Vendor cannot modify another vendor's order items | `acceptance/refunds.test.js` / vendor fulfilment isolation (`403 ORDER_ITEM_FORBIDDEN`, no state change) | Passed |
| Failed payment never marks the order paid | `acceptance/checkout.test.js` + `acceptance/webhooks.test.js` (verify + `payment.failed` webhook leave the order `pending_payment`) | Passed |
| Expired reservations released exactly once | `acceptance/checkout.test.js` (delayed job + sweeper call the same idempotent conditional `held → released` transition) | Passed |
| Refunds never exceed eligible paid amount | `acceptance/refunds.test.js` (`REFUND_EXCEEDS_ELIGIBLE` / `REFUND_EXCEEDS_PAID`; repeated approval does not double-refund) | Passed |

---

## 3. Playwright E2E (executed)

`npm run test:e2e` starts its own API (`e2e/start-api.mjs`, port 4000) and Vite dev server (port 5173). The API bootstrap refuses any database name not ending in `_e2e`, drops and re-seeds `vendora_e2e`, uses Redis DB 2, `NODE_ENV=test`, `PAYMENT_TEST_DRIVER=mock`, `RATE_LIMIT_DISABLED=true`, workers and sweeper disabled.

| # | Spec | Flow | Result |
| --- | --- | --- | --- |
| 1 | `admin.spec.js` | Admin signs in; dashboard KPIs, Top vendors, Needs attention and every console section render | ok (12.6 s) |
| 2 | `admin.spec.js` | Customer is redirected from `/admin*` and `/vendor*`; vendor from `/admin*` and `/orders`; admin from `/orders` and `/vendor` | ok (12.0 s) |
| 3 | `admin.spec.js` | Anonymous deep link → sign in → returned to requested page | ok (2.1 s) |
| 4 | `customer.spec.js` | Register → add to bag → apply `WELCOME10` (grand total drops) → checkout with new address → mock capture → Paid order page, cleared cart, no duplicate on reload, account and notifications render | ok (9.7 s) |
| 5 | `customer.spec.js` | Simulated failed payment → order stays **Awaiting payment**, failure notice shown, no Paid badge; retry from the order page via `resume-payment` → capture → Paid | ok (9.0 s) |
| 6 | `customer.spec.js` | Seeded customer signs in and views order history without errors | ok (2.7 s) |
| 7 | `vendor.spec.js` | Register → apply as vendor → pending card and `/vendor` redirect → admin approves → studio unlocks → publish product with variant + image URL → admin approves product → new customer finds product via search, buys and pays → vendor sees paid order → processing → shipped with carrier/tracking → delivered | ok (25.4 s) |
| 8 | `vendor.spec.js` | Seeded approved vendor opens studio, catalogue and inventory | ok (4.1 s) |

**Final E2E run: 8 passed (1.5 m).**

Notes from the iterative runs (kept for honesty):
- Run 1: 2 passed / 6 failed — test-side issues: strict-mode violation in a helper locator, an invalid combined selector, wrong expected H1 text, and an assertion expecting the product name in an input value via `getByText`.
- Run 2: 4 passed / 4 failed — remaining wrong expectations in the specs (account heading is `Hello, <first name>`; pending order status label is "Awaiting payment"; admin approve for a published listing is direct rather than through the confirmation dialog).
- Run 3: 7 passed / 1 failed — the product-moderation approval dialog assumption.
- Run 4: **8 passed**. All fixes were in `e2e/*.spec.js` / `e2e/helpers.js`; no product code was changed to make tests pass.

Earlier frontend runtime fix: `ConfirmProvider` was missing above the router, which crashed vendor/admin/order pages at runtime; `frontend/src/main.jsx` now wraps `<App />` with `<ConfirmProvider>` inside `<BrowserRouter>`.

---

## 4. Static checks and build (executed after final code edits)

- `npm run lint` → `eslint src --max-warnings=0` → clean.
- `npm run build` → `vite v8.4.6 … ✓ built in 3.98s`; output in `frontend/dist` (not committed).
- Backend has no TypeScript and no build step; no Python anywhere.

---

## 5. Not executed / not verified (and why)

| Item | Status | Reason | What would verify it |
| --- | --- | --- | --- |
| Razorpay order creation, Checkout.js, signature verification against real SDK responses, refunds API, webhook delivery | **Untested against Razorpay** | No Razorpay sandbox credentials in the environment. The real provider is implemented with the official `razorpay` SDK (`services/payments/realProvider.js`) and follows the documented flows, but was not called over the network. Tests and E2E use the gated mock driver (`PAYMENT_TEST_DRIVER=mock`, refused in production, simulator endpoint 404 unless active). | Put sandbox keys + webhook secret in `.env`, run a payment with a Razorpay test card, deliver webhook events from the dashboard to `/api/v1/webhooks/razorpay`. |
| Cloudinary uploads | **Untested** | No Cloudinary credentials. `STORAGE_DRIVER=local` was used throughout. | Set `STORAGE_DRIVER=cloudinary` with real keys and upload via vendor editor / `POST /uploads`. |
| SMTP delivery (Nodemailer) | **Untested** | No SMTP credentials. Without SMTP config the email processor logs instead of sending. | Configure `SMTP_*` and trigger an order confirmation. |
| Docker images and Compose | **Not built** | Docker was not installed in the build environment. `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `docker-compose.yml` and `.dockerignore` files are authored and committed but have never been executed. | `docker compose up --build` on a machine with Docker, or the `docker` job in CI. |
| GitHub Actions workflow | **Not executed** | Authored at `.github/workflows/ci.yml`; cannot run here. | Push to GitHub and observe the `verify` and `docker` jobs. CI uses Node 24, `mongo:7` with an initiated single-node replica set, `redis:7-alpine`, and the same test commands as above with `TEST_MONGODB_URI` / `E2E_MONGODB_URI` pointing at the service containers. |
| Redis-backed rate-limit store | **Not implemented** | `express-rate-limit` uses its in-memory store. Limits work per API process; they are not shared across replicas. | Add a Redis store (e.g. `rate-limit-redis`) before relying on limits as a hard control at scale. |
| Realtime Socket.IO browser assertions | **Not asserted in E2E** | Socket.IO server + Redis adapter + client shell exist and the app connects in dev, but no Playwright test asserts a live push. | Add an E2E test with two contexts (vendor/admin action → customer notification badge updates). |
| Cross-browser E2E | **Not run** | Chromium only. | Install WebKit/Firefox in Playwright config and run. |
| Multi-instance / load / performance testing | **Not performed** | Out of scope for local verification. | Load test against a deployed stack. |

### Environment caveats

- The system MongoDB on port 27017 is a standalone instance and was deliberately not used; all transactional flows need the replica set on 27018 (`--replSet rs0`). README and docs state this requirement.
- The Vite dev server binds to `localhost`; use `http://localhost:5173`.
- E2E requires ports 4000 and 5173 to be free (Playwright starts both servers itself).

---

## 6. Scope delivered

- **Backend (Express 5, ESM, JavaScript only):** 21 Mongoose models with 126 indexes; auth (JWT cookie + CSRF double-submit, Bearer exemption, DB reload per request); RBAC; strict Zod validation everywhere; server-authoritative integer-paise pricing engine; transactional multi-vendor checkout with atomic SKU reservation, idempotency keys, reservation expiry via delayed BullMQ job + sweeper, payment verification and webhook processing with a unique event ledger, late-capture handling, refunds bounded by paid amount, disputes, reviews with moderation, coupons with redemption ledger, vendor onboarding/moderation/suspension, admin analytics/categories/coupons/settings/audit/queues, notifications, transactional outbox, Socket.IO + Redis adapter, Cloudinary/local storage abstraction, Nodemailer, Helmet, CORS, Pino, Swagger at `/api/docs`, `/health`, seed and index scripts.
- **Frontend (React 19, Vite 8, Tailwind v4):** editorial storefront (home, products with filters/search, product detail, vendors, vendor storefront, cart, checkout, orders, order detail with invoice, notifications, sell page, auth pages), customer account (profile, addresses, reviews), vendor studio (overview, products, product editor with SKUs and uploads, inventory, orders with fulfilment, analytics, storefront profile), admin console (overview with KPIs/Recharts, vendor applications, vendors, products moderation, orders, refunds, disputes, reviews, categories, coupons, users, audit logs, settings), route guards, `VendorGate`, realtime client, confirm/prompt modals, toasts.
- **Tests:** 10 Vitest/Supertest files (119 tests) and 3 Playwright specs (8 flows).
- **Ops & docs:** `.env.example`, `frontend/.env.example`, Dockerfiles, nginx config, Compose file, GitHub Actions CI, README, `docs/API.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/DEPLOYMENT.md`, `docs/TESTING.md`, this report.

### Known limitations / follow-ups

1. Real Razorpay, Cloudinary and SMTP paths are unverified without credentials (section 5).
2. Docker and CI files are unexecuted locally.
3. Rate limiter is in-memory per process.
4. The frontend main bundle is ~1.36 MB (380 kB gzip); route-level code splitting would reduce first load.
5. Realtime updates and cross-browser behaviour are not covered by E2E.
6. The test-only mock payment driver must never be enabled in production; the code enforces this (`mockDriverEnabled()` is false when `NODE_ENV=production`), and CI/docs keep `PAYMENT_TEST_DRIVER` out of production configuration.
