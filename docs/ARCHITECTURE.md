# Vendora Architecture

## 1. System overview

```
                        ┌──────────────────────────────────────────────────────┐
                        │                   Browser (SPA)                      │
                        │  React 19 · React Router · TanStack Query · Zustand  │
                        │  Storefront  ·  Vendor studio  ·  Admin console      │
                        └───────────────┬───────────────────────┬──────────────┘
                              HTTPS/JSON │                       │ WebSocket
                                          ▼                       ▼
                        ┌──────────────────────────────────────────────────────┐
                        │      Web tier: nginx (prod) / Vite proxy (dev)       │
                        │  static SPA · /api · /uploads · /socket.io · /health │
                        └───────────────────────┬──────────────────────────────┘
                                                ▼
   ┌───────────────────────────────────────────────────────────────────────────────────┐
   │                         API service  (Express 5, ESM)                             │
   │  helmet · cors · requestId · pino-http · raw webhooks · json · cookies · CSRF     │
   │  rate limits · strict Zod validation · auth/RBAC · controllers → services → models │
   └───────┬──────────────────────────┬────────────────────────────┬───────────────────┘
           │                          │                            │
           ▼                          ▼                            ▼
   ┌──────────────┐          ┌──────────────────┐         ┌──────────────────────────┐
   │  MongoDB     │          │  Redis           │         │  External providers      │
   │  replica set │          │  BullMQ queues   │         │  Razorpay (or gated mock)│
   │  (txns)      │          │  Socket.IO adapter│        │  Cloudinary / local disk │
   └──────────────┘          │  rate-limit store*│        │  SMTP (Nodemailer)       │
           ▲                 └────────┬─────────┘         └──────────────────────────┘
           │                          │
   ┌───────┴──────────────────────────▼───────────────────────────────────────────────┐
   │  Worker service (separate process in prod, optional inline in dev)               │
   │  queues: maintenance (reservation sweep) · notifications · emails                 │
   │  relay: OutboxEvent → queues · sweeper: every 30s releases expired reservations  │
   └──────────────────────────────────────────────────────────────────────────────────┘
```

\* express-rate-limit uses its in-memory store; Redis is used for BullMQ and the Socket.IO adapter (see limitations in `docs/REPORT.md`).

### Processes

| Process | Entry point | Responsibility |
| --- | --- | --- |
| API | `backend/src/server.js` | HTTP + Socket.IO gateway. Optionally runs workers in-process when `INLINE_WORKERS=true` (development convenience). |
| Worker | `backend/src/workers/index.js` | BullMQ consumers for maintenance/notifications/emails and the periodic reservation sweeper. Started with the API + worker when `ENABLE_SWEEPER=true`. |
| Web | nginx serving `frontend/dist` | Static assets + reverse proxy to the API. |

### Backend layering

```
routes/        URL + middleware + Zod validation wiring
controllers/   HTTP translation (parse request → call service → shape response, audit)
services/      Business rules and transactions (checkout, payments, orders, refunds, catalog, analytics…)
models/        Mongoose schemas, indexes and instance methods
middleware/    auth, rbac, csrf, validate, rateLimit, upload, error, requestContext
jobs/, workers/ BullMQ queues, processors, outbox relay
sockets/       authenticated Socket.IO gateway + emitter built on @socket.io/redis-emitter
utils/         ApiError, pricing engine, tokens, id helpers
validators/    strict Zod schemas (common.js exposes partialStrict)
```

Every controller returns through helpers that render `{ success, data }`; errors are normalised by `middleware/error.js` into `{ success: false, error: { code, message, details? }, requestId }`. Unexpected errors are logged with their request id and never leak stack traces to clients.

---

## 2. Request pipeline (`backend/src/app.js`)

1. `requestContext` – assigns/propagates `X-Request-Id`, attaches a request-scoped Pino child logger.
2. Security headers via Helmet (cross-origin resource policy relaxed for images, no-referrer).
3. CORS with explicit origin allow-list and credentials; preflight handled by `cors` for all routes.
4. `pino-http` request logging in non-test environments.
5. **`/api/v1/webhooks` mounted before `express.json()`** – webhook routes capture the raw body for HMAC verification.
6. `express.json` (1 MB) and `express.urlencoded`.
7. `cookie-parser`.
8. `/uploads` static files with `nosniff` and cross-origin resource policy headers (local storage driver).
9. **CSRF protection on `/api/v1`** – double-submit cookie: for cookie-authenticated unsafe methods the `X-CSRF-Token` header must match the `vendora_csrf` cookie; comparison is constant-time. `Authorization: Bearer` clients are exempt. `/auth/login`, `/auth/register`, `/auth/logout` are exempt so sessions can be established/renewed.
10. `/api/docs` (Swagger UI with restrictive CSP), `/api/docs.json`, `/health`.
11. `/api/v1` router, 404 handler, centralised error handler.

In production `app.set('trust proxy', TRUST_PROXY)` ensures `req.ip` reflects the client behind nginx.

---

## 3. Authentication, sessions and RBAC

- **Passwords** hashed with bcrypt (`bcryptjs`).
- **Sessions** are stateless JWTs signed with `JWT_SECRET` (`JWT_EXPIRES_IN`, default 7d) stored in the `httpOnly`, `SameSite=Lax` (configurable) `vendora_session` cookie. `COOKIE_SECURE` defaults to `true` in production.
- **`authenticate`** verifies the cookie or Bearer token, then **reloads the user from MongoDB** and rejects disabled accounts. Role and suspension changes therefore take effect on the next request.
- **RBAC helpers**: `requireRole(...roles)`, `requireCustomer`, `requireVendor`, `requireAdmin`, `loadOwnVendor` (resolves the caller's vendor record), `requireApprovedVendor` (`403 VENDOR_NOT_ACTIVE` for pending/rejected/suspended). Vendor product/order queries always filter by the caller's vendor id, so cross-vendor access ends in 404/403.
- **Vendor onboarding**: `POST /vendor/apply` creates an application bound to the user (one pending/approved application per user; rejected applicants may resubmit). Approval by an admin creates/activates the `Vendor` and flips `user.role` to `vendor`; the storefront unlocks on the next `/auth/me` bootstrap.

---

## 4. Money and pricing engine (`backend/src/utils/pricing.js`)

- All amounts are **integer paise**; no floating point is used for money.
- Pure functions compute per-line subtotals, proportional discount allocation using the **largest-remainder method** so the sum of line discounts equals the coupon discount exactly, GST (per-vendor tax rate in basis points), per-vendor shipping (flat fee, free above threshold, no shipping on fully discounted lines), grand totals, platform commission per vendor group and vendor payouts.
- Coupons: percent or fixed, capped by `maxDiscount`, gated by `minOrderAmount`, scoped to all/vendor/category, with per-user and total usage limits enforced from `CouponRedemption`.
- Pricing is recomputed server-side at cart preview and again inside the checkout transaction. Customer DTOs strip `commissionTotal` and `vendorPayout`; only vendor/admin serializers include them.

---

## 5. Catalogue model

```
Category ──< Product ──< SKU
                 │         │
                 └── vendor (Vendor)   └── inventory: stock, reserved, sold
```

- `SKU.stock` is the physical on-hand quantity; `SKU.reserved` is held for pending checkouts; availability is `stock - reserved` (never stored denormalised). `sold` is incremented when payment is captured.
- A product becomes publicly visible only when product is `published`, `moderationStatus = approved`, its vendor is `approved` and its category is active. New/updated products by vendors go to `pending` moderation.
- Product images accept either uploaded files (`/uploads`, validated by magic bytes) or remote URLs; storage is abstracted in `services/storageService.js` (`local` disk or Cloudinary).
- Reviews require a delivered/paid order item, start as `pending`, and only approved reviews affect product/vendor rating aggregates (recomputed by the service).

---

## 6. Checkout — atomic multi-vendor reservation

`services/checkoutService.js` (`createCheckout`) runs one MongoDB **transaction** (requires a replica set):

1. **Idempotency**: look up `Order` by `{ customer, idempotencyKey }`. If it exists and belongs to the same cart fingerprint, return it (no new reservation). A reused key with a different cart returns `409 IDEMPOTENCY_KEY_REUSED`.
2. Load the cart, saved address (ownership checked) and active settings/coupon.
3. Re-price the cart **from current SKU prices** with `utils/pricing.js`. If a SKU became inactive/unpublished/unavailable → `PRODUCT_UNAVAILABLE`/`INSUFFICIENT_STOCK`.
4. **Reserve stock per SKU** with a conditional update:

   ```js
   SKU.findOneAndUpdate(
     { _id: skuId, isActive: true, $expr: { $gte: [{ $subtract: ['$stock', '$reserved'] }, qty] } },
     { $inc: { reserved: qty } },
     { session, new: true },
   )
   ```

   Because the predicate and increment are a single atomic document operation, concurrent buyers racing for the final unit are serialised by MongoDB: exactly one matches the predicate, the rest get `null` → `409 INSUFFICIENT_STOCK` and the transaction aborts, rolling back earlier increments. Stock can never go negative.
5. Create `InventoryReservation` rows (`held`, `expiresAt = now + reservationMinutes`) and `OrderItem` snapshots grouped by vendor (prices, tax, shipping, discount, commission and payout frozen at purchase time).
6. Create the `Order` (`pending_payment`, totals, address snapshot, `idempotencyKey`, `reservationExpiresAt`) and a `Payment` record (`created`).
7. Clear the customer's cart **conditionally inside the same transaction**.
8. Commit. Only after commit is the provider order created (`paymentSessionService`); if that fails the order stays pending and can be retried/cancelled. A delayed BullMQ job (`reservation.expire`, jobId = order id) is enqueued for `expiresAt`; enqueue failures are tolerated because the periodic sweeper is the durable fallback.

Because the order snapshot is immutable and grouped per vendor, one checkout can contain items from several vendors while each vendor only sees and fulfils its own groups.

### Reservation expiry

`processReservationExpiry` / `processReservationSweep` transition `held → released` with conditional updates and decrement `SKU.reserved` in the same transaction as cancelling the order (`pending_payment → cancelled`). Both the delayed job and the sweeper call the same idempotent service, so an expired reservation is released **exactly once** even if both fire or a job is retried. Stock is released only for reservations still `held`; late payment captures never re-commit stock (see below).

---

## 7. Payments

### Provider abstraction

`services/payments/provider.js` selects the driver at runtime:

| Driver | When | Behaviour |
| --- | --- | --- |
| `realProvider` | default | Razorpay Node SDK: create order, fetch payment, verify checkout signature HMAC-SHA256(`order_id\|payment_id`, key secret), create refund, verify webhook HMAC-SHA256(rawBody, webhook secret). |
| `mockProvider` | only when `NODE_ENV !== 'production'` **and** `PAYMENT_TEST_DRIVER=mock` | Fully in-memory deterministic test double. `mockDriverEnabled()` returns false in production, so the double can never be enabled there. |

The checkout session returned to the browser contains `provider`, `isMock`, `testMode`, `keyId` (for the mock: `rzp_test_vendora_mock`), `providerOrderId`, `amount`, `currency` and display metadata. Secrets never leave the server. `POST /api/v1/payments/test-simulate` responds `404` unless the mock provider is active. The mock never claims a real payment succeeded: it creates clearly labelled simulated payments that still travel through the **same** `/payments/verify` endpoint and server-side validation as real ones.

### Verification (`POST /payments/verify`)

1. `authenticate` + `requireCustomer`.
2. Look up the order by `razorpay_order_id`, **check ownership first** (`403 PAYMENT_OWNERSHIP` for another user's order), then the `Payment` record.
3. Verify the checkout signature with the provider secret.
4. **Fetch the payment from the provider by id** and validate: `id`, `order_id`, `amount` (must equal the order's payable amount), `currency` and `status === 'captured'`. Failed, authorised-only or underpaid payments are rejected (`PAYMENT_VERIFICATION_FAILED`) and the order remains `pending_payment`.
5. On success, an idempotent transaction confirms the payment/order (`paid`, items `placed`), converts `held` reservations to `committed` (decrementing `stock` and `reserved`, incrementing `sold`), records coupon redemptions, writes an audit log/outbox event and emits realtime notifications to customer, vendors and admins.
6. Replaying verification for an already-paid order returns success without double-committing stock or changing totals.

### Webhooks (`POST /api/v1/webhooks/razorpay`)

- The raw body is verified against `X-Razorpay-Signature` **before** any database access; invalid signatures → `400` with zero writes.
- Accepted event ids are inserted into the `WebhookEvent` ledger (unique `eventId`). A duplicate insert conflict (including simultaneous deliveries) returns `200 { received: true, duplicate: true }`. Events whose processing previously failed stay re-claimable so provider retries can succeed; a processing failure returns `500`.
- Event handling fetches the payment from the provider and applies the same validation as `/payments/verify`; `payment.captured`/`order.paid` confirm pending orders, `payment.failed` records the failed attempt without marking anything paid, refund events update refund state.
- **Late capture**: if a captured payment arrives for an order whose reservation already expired (order cancelled/released), the payment is recorded, the order is flagged `isLatePayment` and a full refund request is created for admin processing. Stock is not re-reserved.

### Refunds and disputes

- Customers request refunds against paid orders/groups within category-specific windows. Eligible amount = paid amount for the items minus any refunds already requested/approved (per item/group).
- Admin approval validates `amount ≤ eligible remaining` (approving more → `REFUND_EXCEEDS_ELIGIBLE`), calls the provider refund API (or the mock in tests), and records the ledger entry idempotently; repeated approvals cannot double-refund. Refunds never exceed the captured paid amount.
- Disputes are tracked with a status workflow and admin resolution notes.

---

## 8. Background jobs, outbox and realtime

- **Queues** (`jobs/queues.js`): `vendora-maintenance`, `vendora-notifications`, `vendora-emails`. Queues are disabled in Vitest unless `ENABLE_QUEUES_IN_TEST=true`; processors are invoked directly by tests where needed.
- **Outbox**: state changes that need side effects write an `OutboxEvent` in the same transaction; `jobs/relay.js` (and the worker) delivers pending events to queues at-least-once. Processors are idempotent (notifications keyed by dedupe keys, reservation transitions conditional).
- **Processors**: reservation expiry, reservation sweep, notification fan-out (DB `Notification` rows + realtime emit), email rendering (Nodemailer SMTP; when SMTP is not configured emails are logged instead of sent), invoice generation.
- **Sweeper**: `workers/runner.js` enqueues a sweep job every `SWEEPER_INTERVAL_MS` (default 30 s) when `ENABLE_SWEEPER=true`; the dedicated worker container owns it in the Docker setup.
- **Sockets**: `sockets/index.js` authenticates Socket.IO handshakes using the same session cookie/JWT, joins each socket to `user:<id>` and `role:<role>` rooms, and uses `@socket.io/redis-adapter` so messages emitted by API or worker processes reach sockets connected to any instance. `sockets/emitter.js` publishes events (order updates, notifications, moderation results) from services.

---

## 9. Security controls

| Area | Implementation |
| --- | --- |
| Passwords | bcrypt hashing; change-password verifies the current password |
| Sessions | httpOnly signed JWT cookie (SameSite=Lax by default, Secure in production); DB reload on every request |
| CSRF | double-submit cookie + `X-CSRF-Token` header with constant-time compare; Bearer clients exempt |
| RBAC / IDOR | role middleware + ownership lookups; customer resources are always queried by `{ _id, customer: req.user._id }`; vendor endpoints scope by owned vendor id |
| Input validation | strict Zod schemas on body/query/params; unknown keys rejected; bounded pagination |
| Rate limiting | express-rate-limit on auth, checkout, payments and global API buckets (in-memory store) |
| Headers | Helmet, no `x-powered-by`, restrictive CSP on Swagger UI, `nosniff` on uploads |
| Uploads | Multer memory storage, 6 files max, size cap, MIME + magic-byte validation, random names, no executables, served with `X-Content-Type-Options` + cross-origin resource policy |
| Webhooks | raw-body HMAC before DB access, event-id ledger for exactly-once processing |
| CORS | explicit origin allow-list with credentials |
| Auditing | `AuditLog` records admin/sensitive actions with actor, action, entity and metadata |
| Errors | centralised handler; internal details only in logs, request ids returned to clients |
| Secrets | environment variables only; `.env*` ignored except `.env.example`; no secrets in frontend bundle |

---

## 10. Frontend architecture

- **Routing** (`App.jsx`): public storefront under `SiteLayout` (`/`, `/products`, `/products/:slug`, `/vendors`, `/vendors/:slug`, `/sell`, `/about`-style pages, `/login`, `/register`), customer account area (`/account`, `/account/addresses`, `/account/reviews`), `/orders`, `/orders/:id`, `/notifications`, vendor studio (`/vendor/*`) and admin console (`/admin/*`).
- **Guards**: `ProtectedRoute` (session + optional role list), `GuestOnly` (redirects signed-in users), `safeNext` (same-origin relative redirect only), `VendorGate` (status card for pending/rejected/suspended vendors instead of a console full of 403s).
- **State**: TanStack Query for server state (query keys per resource, invalidation after mutations), Zustand for auth/session (`bootstrap()` on app start, `vendor` status) and toasts.
- **API client** (`lib/api.js`): axios with `withCredentials`, reads the `vendora_csrf` cookie and sets `X-CSRF-Token` on unsafe methods, normalises errors (`apiErrorMessage`, `apiErrorCode`) and clears the session on 401 via a registered handler.
- **Realtime**: `lib/socket.js` connects Socket.IO to the same origin (`VITE_SOCKET_URL` override); notifications badge and order status update live.
- **Design system**: Tailwind v4 (`@theme` tokens) — ivory `#f7f2ea`, forest green `#16342b`, terracotta `#d06f46`, Fraunces display + Inter body. `components/ui.jsx` provides buttons, fields, modals, badges, tabs, pagination, skeleton/empty/error states, `SafeImage` with fallback, `ConfirmProvider`/`useConfirm`, `Toaster`. `SearchForm` keeps URL-driven list searches controlled without effects. `PaymentPanel` is split into a keyed `PaymentSheet` so opening a session resets local state.
- **Checkout UX**: cart → checkout (address selection/creation, server quote, `Idempotency-Key` generated per checkout attempt) → payment sheet (mock simulate buttons when `isMock`, or Razorpay Checkout.js when real) → order page. Pending orders can resume payment from the order page; expiry is shown with a ticking countdown.
- **Dashboards**: vendor overview/inventory/orders/product editor with variant rows and image uploader; admin overview KPIs and GMV chart (`recharts`), moderation queues, prompt modals for reasons/notes, settings editor.

---

## 11. Key design trade-offs

- **Separate `OrderItem` groups per vendor** instead of embedding items in the order: enables per-vendor fulfilment, commission and refunds while keeping one payment per checkout.
- **Immutable snapshots**: order items freeze price, tax, shipping and commission, so later catalogue or settings changes never rewrite history.
- **Provider fetch as source of truth**: never trusting client-reported payment status or webhook payload amounts alone; both verification paths re-fetch the payment.
- **Gated mock driver** rather than skipping payments in tests, so acceptance tests exercise the same verify/ledger/state machine code as production.
- **In-process worker option** for developer ergonomics, with an explicit standalone worker for production (sweeper owned by the worker, not duplicated in the API).
