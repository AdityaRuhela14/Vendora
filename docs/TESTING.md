# Testing Guide

Vendora has three automated layers plus static checks:

| Layer | Tool | Command | Scope |
| --- | --- | --- | --- |
| Static | ESLint 10 (flat config) | `npm run lint` | Frontend (`--max-warnings=0`) |
| Build | Vite 8 | `npm run build` | Production bundle compiles |
| Backend unit / integration / security / acceptance | Vitest 5 + Supertest | `npm test` | 10 files, 119 tests |
| End-to-end | Playwright 1.66 (Chromium) | `npm run test:e2e` | 3 spec files, 8 browser flows against a real API + Vite app |

> Only claim a suite passes after running it in the target environment. Results observed during delivery are recorded in [`docs/REPORT.md`](docs/REPORT.md).

---

## 1. Prerequisites

- Node.js ≥ 20.11
- MongoDB **replica set** on `127.0.0.1:27018` with replica set name `rs0` (the test defaults assume this port so the developer's normal `27017` standalone instance is never touched)
- Redis on `127.0.0.1:6379`
- Playwright Chromium browser: `npx playwright install chromium` (CI uses `--with-deps`)

Vitest suites set their own environment in `backend/tests/setup.js` before importing application modules:

| Variable | Test value |
| --- | --- |
| `NODE_ENV` | `test` |
| `MONGODB_URI` | `process.env.TEST_MONGODB_URI` or `mongodb://127.0.0.1:27018/vendora_test?replicaSet=rs0` |
| `REDIS_URL` | `process.env.TEST_REDIS_URL` or `redis://127.0.0.1:6379/1` |
| `PAYMENT_TEST_DRIVER` | `mock` |
| `RATE_LIMIT_DISABLED` | `true` |
| `INLINE_WORKERS`, `ENABLE_SWEEPER` | `false` |
| `STORAGE_DRIVER` | `local` (temp upload directory) |

Safety rails: `tests/globalSetup.js` drops **only** a database whose name ends with `_test` and refuses anything else. Each test file runs in its own worker (`fileParallelism` with isolated processes), connects to the same test database, and clears collections in `beforeEach` (helpers also reset the in-memory payment double between tests).

### Running

```bash
npm test                                   # everything in backend/tests
npm run test:unit                          # tests/unit (pricing engine)
npm run test:integration                   # integration + security + acceptance
cd backend && npx vitest run tests/acceptance/checkout.test.js   # one file
cd backend && npx vitest run -t "final-unit race"                # one test by name
```

With override URIs:

```bash
TEST_MONGODB_URI="mongodb://127.0.0.1:27017/vendora_test?replicaSet=rs0" TEST_REDIS_URL="redis://127.0.0.1:6379/1" npm test
```

---

## 2. Backend suites (Vitest + Supertest)

Supertest drives the real Express app (`createApp()`) against the real MongoDB replica set and Redis; nothing is mocked except the **payment provider**, which is replaced by the gated in-memory double through `PAYMENT_TEST_DRIVER=mock` (the same code path the browser uses locally).

| File | Tests | What it covers |
| --- | --- | --- |
| `tests/unit/pricing.test.js` | 28 | Integer-paise arithmetic, largest-remainder discount allocation, GST, per-vendor shipping, free-shipping thresholds, commission/payout, coupon validation and stacking rules, rounding edge cases |
| `tests/integration/auth.test.js` | 9 | Register/login/logout/me, duplicate email, password policy, cookies, CSRF cookie issuance, profile update, change password |
| `tests/integration/catalog.test.js` | 8 | Visibility rules (published + approved + approved vendor + active category), filters (category/vendor slug or id, rupee price range, rating, stock), sorting, pagination metadata, detail payload with live available stock and public reviews |
| `tests/integration/cart.test.js` | 8 | Customer-only access, add/merge/update/remove/clear, stock and purchasability checks, server quote with coupon, preview |
| `tests/integration/vendor.test.js` | 7 | Apply / duplicate application / re-apply after rejection, status endpoint, approval flips role, product & SKU CRUD, moderation states, vendor isolation |
| `tests/integration/admin.test.js` | 9 | Anonymous → 401 and customer/vendor → 403 on every admin endpoint, vendor approve/reject/suspend/reinstate, product & review moderation, categories, coupons, users, settings, orders, audit log |
| `tests/security/security.test.js` | 8 | Security headers, CORS allow-list, CSRF enforcement for cookie sessions (Bearer exempt), IDOR across orders/payments/refunds/disputes/addresses, RBAC, upload validation, webhook signature failure, no sensitive fields in customer payloads |
| `tests/acceptance/checkout.test.js` | 20 | Full checkout + reservation + payment confirmation flows; final-unit race; stock never negative; idempotent repeated checkout; failed/underpaid payments never mark paid; expiry releases once; late capture after expiry; payment ownership; coupon limits; commission hidden from customers |
| `tests/acceptance/webhooks.test.js` | 11 | Invalid signature rejected before any write; duplicate sequential and simultaneous deliveries processed once; failed event re-claimed on retry; processing failure returns 500; captured/failed/refund events; late-capture handling; webhook vs verify convergence |
| `tests/acceptance/refunds.test.js` | 11 | Refund eligibility rules and windows; refunds never exceed eligible paid amount; repeated approvals are idempotent; vendor cannot read/modify another vendor's order items; disputes; verified-buyer reviews and moderation; moderation permission checks |

### Acceptance-critical mapping

| Requirement | Proven by |
| --- | --- |
| Final-unit race → exactly one succeeds | `checkout.test.js` › "ACCEPTANCE: final-unit race — exactly one of several concurrent buyers succeeds; stock never goes negative" (concurrent requests against one remaining unit) |
| Stock never negative | The same race test plus reservation release/commit tests asserting `stock ≥ 0`, `reserved ≥ 0`, `reserved ≤ stock` |
| Repeated checkout → no duplicate order | `checkout.test.js` › repeated checkout with the same `Idempotency-Key` returns the same order and reserves once; conflicting cart reuse rejected |
| Repeated webhooks → no duplicate processing | `webhooks.test.js` › sequential duplicates and a simultaneous burst for the same event id are processed exactly once |
| Vendor cannot modify another vendor's order items | `refunds.test.js`/vendor fulfilment tests: `PATCH /vendor/orders/:orderId/groups/:groupId/fulfilment` by a non-owning vendor → `403 ORDER_ITEM_FORBIDDEN` and no state change |
| Failed payment never marks paid | `checkout.test.js` + `webhooks.test.js`: failed/underpaid verification and `payment.failed` webhooks leave the order `pending_payment` with payment not captured |
| Expired reservations released once | `checkout.test.js`: expiry processing run repeatedly/delayed job + sweeper releases stock exactly once; expired orders rejected for payment |
| Refunds never exceed eligible paid amount | `refunds.test.js`: exceeding eligible/paid amount → `REFUND_EXCEEDS_ELIGIBLE`/`REFUND_EXCEEDS_PAID`, repeated approval does not double-refund |

Tests intentionally run against the real database and real transactions: a standalone MongoDB without replica-set support will make the acceptance suites fail (by design — those guarantees depend on transactions).

---

## 3. Playwright end-to-end suite

```bash
npx playwright install chromium     # once
npm run test:e2e                    # ports 4000 and 5173 must be free
npx playwright test e2e/customer.spec.js
npx playwright show-report          # HTML report (playwright-report/)
```

`playwright.config.js` starts an isolated stack for the run:

1. **`node e2e/start-api.mjs`** (port 4000)
   - refuses to run unless the database name ends in `_e2e` (default `mongodb://127.0.0.1:27018/vendora_e2e?replicaSet=rs0`)
   - drops `vendora_e2e` and re-runs `backend/scripts/seed.js` for a deterministic starting state
   - starts the real server (`backend/src/server.js`) with `NODE_ENV=test`, `PAYMENT_TEST_DRIVER=mock`, `RATE_LIMIT_DISABLED=true`, `INLINE_WORKERS=false`, `ENABLE_SWEEPER=false`, Redis DB 2
2. **`npm run dev -w frontend`** (port 5173) proxying `/api`, `/uploads`, `/socket.io` to the API via `VITE_API_TARGET`.

If either port is already in use ("port is already used"), stop your local `npm run dev` and re-run. Specs create uniquely-named customers, vendors and products per run, so the suite does not depend on data left by previous runs (and the database is reset each time anyway).

| Spec | Tests | Flow |
| --- | --- | --- |
| `e2e/customer.spec.js` | 3 | Register → browse → add to cart → apply `WELCOME10` (total drops) → checkout with a new address → mock capture → order page shows Paid + order number → orders list → reload keeps Paid without duplicates → cart cleared → account/notifications render. Failed-payment path: `simulate-failed` shows "Payment failed. No money was captured…", order card is **Awaiting payment**, order page has no `Paid` badge, `resume-payment` → capture → Paid. Seeded customer sign-in and order history. |
| `e2e/vendor.spec.js` | 2 | Register customer → apply as vendor at `/sell` → pending card → `/vendor` redirects to `/account` → admin approves application → vendor lands in studio → publishes product with variant + image URL → product appears in vendor catalogue → admin approves product → new customer finds product via search, buys and pays → vendor sees paid order → placed → processing → shipped (carrier + tracking) → delivered. Plus seeded approved vendor studio/catalogue/inventory smoke. |
| `e2e/admin.spec.js` | 3 | Admin signs in and every console section renders; dashboard aggregates and pending application queue; user search. UI role guards: fresh customer is redirected from `/admin*` and `/vendor*` to `/account`; approved vendor is redirected from `/admin*` and `/orders` to `/vendor`; admin is redirected from `/orders` and `/vendor` to `/admin`. Anonymous deep link → login → returns to the requested page. |

Playwright captures traces and screenshots on failure (`test-results/`) and writes an HTML report (`playwright-report/`). `workers: 1` keeps shared seeded state deterministic.

### What E2E does *not* cover

- Real Razorpay Checkout.js popup and live/sandbox capture or webhook delivery (no credentials; external network) — the mock provider is used and clearly flagged as such.
- Cloudinary uploads and SMTP delivery (local storage and logged emails are used).
- WebSocket realtime updates are not asserted in browser flows (Socket.IO connectivity is exercised implicitly by the site shell; backend emits are unit/integration tested).
- Cross-browser: Chromium only.

---

## 4. CI

`.github/workflows/ci.yml` runs on pushes to `main` and pull requests:

1. `npm ci`
2. Initiates a single-node replica set inside the `mongo:7` service container and waits for primary
3. `npm test` (with `TEST_MONGODB_URI` pointing at the service container, `?replicaSet=rs0`)
4. `npm run lint`
5. `npm run build`
6. Installs Playwright Chromium and runs `npm run test:e2e` against `vendora_e2e` on the service containers
7. Uploads the Playwright report and traces on failure
8. Separate `docker` job builds `backend/Dockerfile` and `frontend/Dockerfile`

The workflow file is committed configuration; it has not executed on GitHub from this environment.

---

## 5. Manual smoke checklist (for a human reviewer)

With the stack running locally in mock mode (`PAYMENT_TEST_DRIVER=mock npm run dev:web` after `npm run seed`):

1. Register a customer, add a product to the bag, apply `WELCOME10`, check out with a new address and pay via "Simulate successful payment" → order shows Paid; try "Simulate failed payment" first on another order and confirm it stays Awaiting payment.
2. Sign in as `pending@vendora.test` → `/sell` shows the pending application. Sign in as admin → Vendor applications → approve `pending` → sign in as the vendor → `/vendor` unlocks.
3. As an approved vendor create a product (with image URL and one variant) and submit for review; as admin approve it under Product moderation; confirm the product appears in the storefront.
4. Place an order containing that vendor's product; as the vendor advance fulfilment through delivered.
5. As admin review the dashboard (GMV chart, top vendors/products), orders, audit logs and settings.
6. Visit `/api/docs` for Swagger UI and `/health` for dependency checks.
