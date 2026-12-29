# Vendora API Reference

Base URL (local): `http://localhost:4000/api/v1`
Interactive docs: `GET /api/docs` (Swagger UI) · OpenAPI JSON: `GET /api/docs.json`
Health: `GET /health` (outside `/api/v1`, returns `503` when MongoDB is unavailable)

---

## Conventions

### Response envelope

Success:

```json
{ "success": true, "data": { "...": "..." } }
```

Error:

```json
{
  "success": false,
  "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [{ "path": "email", "message": "Invalid email address" }] },
  "requestId": "6f0c8e2a-..."
}
```

`X-Request-Id` is echoed on every response (or generated) and appears in structured logs.

### Money

All monetary values are **integer paise** (`₹1,499.00` → `149900`). Public catalogue filters `minPrice` / `maxPrice` are accepted in **rupees** for convenience. Customer-facing order payloads never include `commissionTotal` or `vendorPayout`; those fields exist only on vendor/admin endpoints.

### Pagination

List endpoints accept `page` (default `1`) and `limit` (bounded per endpoint) and return:

```json
{ "items": [], "pagination": { "page": 1, "limit": 12, "total": 0, "totalPages": 0, "hasNext": false, "hasPrev": false } }
```

### Validation

Every request body, query and route param is validated with strict Zod schemas. Unknown keys are rejected with `400 VALIDATION_ERROR` and `details: [{ path, message }]`. PATCH bodies use `.partial()` on strict objects, so at least one valid field must be sent.

### Authentication

Two equivalent mechanisms are supported:

1. **Cookie session (browser)** — `POST /auth/register` or `POST /auth/login` sets an `httpOnly` JWT cookie `vendora_session` and a readable double-submit cookie `vendora_csrf`. Every unsafe request (`POST/PUT/PATCH/DELETE`) must echo the CSRF cookie in the `X-CSRF-Token` header, otherwise `403 CSRF_INVALID`. The frontend axios instance does this automatically.
2. **Bearer token** — send `Authorization: Bearer <jwt>` signed with `JWT_SECRET`. Browser responses never expose the JWT in the body; tests mint tokens directly with the same helper the server uses (`signAccessToken`). Bearer clients are exempt from CSRF.

`authenticate` reloads the user from the database on every request, so deactivation, role changes and suspensions take effect immediately. Roles: `customer`, `vendor`, `admin`. Vendor console endpoints additionally require an approved vendor (`403 VENDOR_NOT_ACTIVE` when pending/rejected/suspended).

### Rate limits

`express-rate-limit` (in-memory store) protects auth, checkout, payment verification and general API traffic. Responses include `RateLimit` / `RateLimit-Policy` headers. `RATE_LIMIT_DISABLED=true` relaxes limits for automated tests and is never used in production. Redis-backed distributed rate limiting is **not** implemented (see `docs/REPORT.md`).

### Idempotency

`POST /checkout` requires an `Idempotency-Key` header (unique per customer). Replaying the same key returns the original order instead of creating a duplicate or reserving stock twice.

### CORS

Allowed origins are `CORS_ORIGINS` (comma separated, defaults to `CLIENT_URL`). Credentials are allowed. In development and in the Docker setup, the browser talks to the same origin through the Vite/nginx proxy so CORS is not exercised.

---

## Authentication & account (`/auth`, `/addresses`)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | public | Create a customer account `{ name, email, password }`; sets cookies; returns `{ user, csrfToken }` |
| POST | `/auth/login` | public | `{ email, password }` → `{ user, csrfToken, vendorStatus? }` |
| POST | `/auth/logout` | public | Clears session cookies |
| GET | `/auth/me` | authenticated | `{ user, vendor }` where `vendor` is `{ id, status, businessName, slug } \| null` |
| PATCH | `/auth/me` | authenticated | Update `name`, `phone` (strict partial) |
| POST | `/auth/change-password` | authenticated | `{ currentPassword, newPassword }` |
| GET | `/addresses` | authenticated | List own addresses |
| POST | `/addresses` | authenticated | Create `{ fullName, phone, line1, line2?, city, state, postalCode, country?, label?, isDefault? }` |
| PATCH | `/addresses/:id` | owner | Update an address (partial) |
| DELETE | `/addresses/:id` | owner | Delete an address |
| PATCH | `/addresses/:id/default` | owner | Mark as default |

Common auth errors: `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `403 ACCOUNT_DISABLED`, `409 EMAIL_TAKEN` (register), `401 INVALID_CREDENTIALS`.

---

## Public catalogue

| Method | Path | Description |
| --- | --- | --- |
| GET | `/products` | Published, approved products from approved vendors. Query: `search`, `category` (slug or id), `vendor` (slug or id), `minPrice`, `maxPrice` (rupees), `minRating`, `inStock`, `sort` (`newest`, `popular`, `price_asc`, `price_desc`, `rating`), `page`, `limit` |
| GET | `/products/suggest` | Typeahead suggestions (`q`) |
| GET | `/products/:slug` | Product detail with images, active SKUs with live `available` stock, vendor, category, approved public reviews |
| GET | `/products/:slug/reviews` | Paginated approved reviews for a product |
| GET | `/categories` | Active categories with product counts |
| GET | `/categories/:slug` | Category detail |
| GET | `/vendors` | Approved vendors (`search`, `sort`, `page`, `limit`) |
| GET | `/vendors/:slug` | Storefront profile, approved products, rating |
| GET | `/settings/public` | Public platform settings (currency, GST rate, shipping/return policy text) |

Products are only visible when **all** of: product `status = published`, `moderationStatus = approved`, vendor `status = approved`, category active.

---

## Cart, checkout, payments and orders (customer)

All routes below require role `customer` except `GET /orders/:id/invoice` (any authenticated owner) and notifications (any authenticated user).

### Cart

| Method | Path | Description |
| --- | --- | --- |
| GET | `/cart` | Cart with live server quote: line items, unavailable/stock issues, applied coupon, discount, GST, shipping, grand total |
| POST | `/cart/items` | `{ skuId, quantity }` (adds/merges; validates stock and purchasable SKU) |
| PATCH | `/cart/items/:skuId` | `{ quantity }` |
| DELETE | `/cart/items/:skuId` | Remove line |
| DELETE | `/cart` | Clear cart |
| POST | `/cart/preview` | Price a hypothetical cart without persisting it (`{ items, couponCode? }`) |

List prices shown in the cart are indicative; totals are recalculated **server-side at checkout**.

### Checkout & payment

| Method | Path | Headers / Body | Notes |
| --- | --- | --- | --- |
| POST | `/checkout` | `Idempotency-Key`, `{ addressId, paymentMethod: "razorpay", couponCode?, customerNote? }` | Validates address, re-prices server-side, reserves stock transactionally, snapshots prices into `OrderItem` groups, creates `pending_payment` order + provider order. Response includes `{ order, checkout: { provider, providerOrderId, amount, currency, keyId, isMock, testMode, name, description, prefill } }` (`checkout` is null when the provider is not configured). Errors: `409 INSUFFICIENT_STOCK`, `409 PRODUCT_UNAVAILABLE`, `400 COUPON_INVALID`, `400 CART_EMPTY`, `400 INVALID_ADDRESS`, `409 IDEMPOTENCY_KEY_REUSED` |
| GET | `/orders/:id/payment-session` | — | Re-open the payment sheet for a `pending_payment` order (checks ownership and reservation window: `409 RESERVATION_EXPIRED` / `409 ORDER_NOT_PAYABLE`) |
| POST | `/payments/verify` | `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }` | Verifies HMAC, fetches the payment from the provider, checks id/order/amount/currency/`captured`, then confirms the order. Ownership is checked first: another user's order → `403 PAYMENT_OWNERSHIP`. Non-captured, failed, underpaid or mismatched payments → `400 PAYMENT_VERIFICATION_FAILED` and the order stays pending (the frontend also recognises the alias `PAYMENT_AMOUNT_MISMATCH`). |
| POST | `/payments/test-simulate` | `{ providerOrderId, outcome: "captured" \| "failed" \| "underpaid" }` | **Only available when the test mock provider is active**; returns `404` otherwise. |
| GET | `/orders` | query `status`, `page`, `limit` | Customer's orders (no commission/payout fields) |
| GET | `/orders/:id` | — | `{ order, refunds, disputes }` — grouped by vendor with timeline, payment summary, eligible refund amount |
| POST | `/orders/:id/cancel` | — | Cancel a `pending_payment` order, release reservations |
| GET | `/orders/:id/invoice` | — | PDF invoice (owner or admin) |

### Post-purchase

| Method | Path | Description |
| --- | --- | --- |
| POST | `/refunds` | `{ orderId, vendorId?, reasonCategory, reason }` — only for paid, non-cancelled orders within policy windows |
| GET | `/refunds` | Own refund requests |
| POST | `/disputes` | `{ orderId, vendorId?, subject, description }` |
| GET | `/disputes` | Own disputes |
| POST | `/reviews` | `{ orderItemId?, productId, vendorId?, rating, title, comment }` — verified buyers only; reviews are created `pending` and published after moderation |
| GET | `/reviews/mine` | Own reviews |
| GET | `/notifications` | Paginated notifications (`unreadOnly`) |
| PATCH | `/notifications/:id/read` | Mark one read |
| POST | `/notifications/read-all` | Mark all read |
| POST | `/uploads` | multipart `images` (≤ 6 files, validated by magic bytes/MIME/size) + `folder` — any authenticated user, but vendors may only upload to `products`, customers only to `avatars`, admins any allowed folder; returns `{ images: [{ url, publicId, alt }] }` |

---

## Vendor console (`/vendor`)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/vendor/apply` | authenticated | Submit or resubmit a vendor application (`businessName`, `description`, contact, address, categories, optional GSTIN). `201` new application, `200` re-apply after rejection, `409 VENDOR_APPLICATION_EXISTS` otherwise |
| GET | `/vendor/application` | authenticated | Current user's application + status |
| GET / PATCH | `/vendor/profile` | approved vendor | Storefront profile |
| GET | `/vendor/products` | approved vendor | Catalogue list with moderation status, filters, pagination |
| POST | `/vendor/products` | approved vendor | Create product with nested `skus[]` (price in paise, stock, optional compare-at, attributes, code). Published products enter moderation (`pending`) |
| GET / PATCH / DELETE | `/vendor/products/:id` | owner vendor | Read / update / delete own product (`404` for another vendor's product) |
| POST | `/vendor/products/:id/skus` | owner vendor | Add variant |
| PATCH / DELETE | `/vendor/products/:id/skus/:skuId` | owner vendor | Update / remove variant (stock cannot drop below reserved units) |
| GET | `/vendor/inventory` | approved vendor | SKU-level stock including `reserved` and `available` |
| GET | `/vendor/orders` | approved vendor | Orders containing this vendor's shipments (own groups only) |
| GET | `/vendor/orders/:id` | approved vendor | Order detail scoped to this vendor |
| PATCH | `/vendor/orders/:orderId/groups/:groupId/fulfilment` | owning vendor | `{ status: "processing" \| "shipped" \| "delivered" \| "cancelled", carrier?, trackingNumber?, trackingUrl?, note? }`. A vendor **cannot** modify another vendor's group: `403 ORDER_ITEM_FORBIDDEN` |
| GET | `/vendor/analytics` | approved vendor | Vendor KPIs, daily sales, top products (`days` 7–180, default 30) |

---

## Admin console (`/admin`)

All admin routes require role `admin` (anonymous → `401`, customer/vendor → `403`).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/admin/analytics` | Platform KPIs, daily sales series, top vendors/products, pending counts (`days`) |
| GET | `/admin/queues` | BullMQ queue depths / worker status |
| GET | `/admin/vendor-applications` | Applications (`status`, `search`, `page`, `limit`) |
| POST | `/admin/vendor-applications/:id/approve` | Approve vendor: creates/activates `Vendor`, flips user role to `vendor` |
| POST | `/admin/vendor-applications/:id/reject` | `{ reason }` required |
| GET | `/admin/vendors` | Vendors list |
| POST | `/admin/vendors/:id/suspend` | `{ reason }` — storefront and vendor console are paused (`403 VENDOR_NOT_ACTIVE`) |
| POST | `/admin/vendors/:id/reinstate` | `{ note? }` |
| GET | `/admin/users` | Users (`role`, `status`, `search`, pagination) |
| PATCH | `/admin/users/:id/status` | `{ status: "active" \| "disabled", reason? }` |
| GET | `/admin/products` | Products with moderation state (`moderationStatus`, `status`, `vendorId`, `search`) |
| PATCH | `/admin/products/:id/moderate` | `{ moderationStatus: "approved" \| "flagged" \| "rejected", note? }` |
| GET / POST | `/admin/categories` | List all / create |
| PATCH / DELETE | `/admin/categories/:id` | Update / delete (blocked while products reference it) |
| GET | `/admin/reviews` | Moderation queue |
| PATCH | `/admin/reviews/:id/moderate` | `{ status: "approved" \| "rejected", note? }` — approvals recompute product/vendor ratings |
| GET / POST | `/admin/coupons` | List / create (`code`, `type: percent\|fixed`, `value`, `maxDiscount`, `minOrderAmount`, `scope: all\|vendor\|category`, `vendorIds`/`categoryIds`, `perUserLimit`, `usageLimit`, `expiresAt`) |
| PATCH / DELETE | `/admin/coupons/:id` | Update / delete |
| GET | `/admin/orders` / `/admin/orders/:id` | All orders / full detail including commission and payouts |
| GET | `/admin/refunds` | Refund requests (`status`) |
| POST | `/admin/refunds/:id/approve` | `{ amount?, note? }` — limited to eligible paid amount; triggers provider refund / ledger entry |
| POST | `/admin/refunds/:id/reject` | `{ note }` |
| GET | `/admin/disputes` | Disputes (`status`) |
| PATCH | `/admin/disputes/:id` | `{ status: "open" \| "under_review" \| "resolved" \| "rejected", resolution?, note? }` |
| GET | `/admin/audit-logs` | Audit trail (`actorId`, `action`, `entityType`, `page`, `limit`) |
| GET / PUT | `/admin/settings` | Platform settings: commission %, GST %, shipping, reservation minutes, policies |

---

## Webhooks

`POST /api/v1/webhooks/razorpay`

- Mounted **before** `express.json()`; the raw request body is captured for signature verification.
- Header `X-Razorpay-Signature` must equal `HMAC_SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)`. Invalid or missing signatures return `400` **without any database write**.
- Every accepted event id is claimed in the `WebhookEvent` ledger (unique index). Duplicate or concurrent deliveries return `200 { received: true, duplicate: true }` and are processed once.
- Handled events: `payment.captured`, `payment.failed`, `order.paid`, `refund.created`/`refund.processed` (and related refund events).
- The handler fetches the payment from the provider and checks id, order id, amount, currency and `captured` before confirming an order (defence in depth against forged or stale events). A capture that arrives after the reservation expired is recorded as a late payment and a full refund is queued — stock is **not** re-committed.
- Processing failures return `500` so the provider retries; the ledger entry is re-claimable until processing succeeds.

---

## Selected error codes

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Zod validation failure (`details[]`) |
| 400 | `CSRF_INVALID` | Missing/mismatched CSRF token |
| 401 | `UNAUTHENTICATED` / `INVALID_CREDENTIALS` | No/expired session; wrong login |
| 400 | `PAYMENT_VERIFICATION_FAILED`, `INVALID_PAYMENT_SIGNATURE`, `IDEMPOTENCY_KEY_REUSED`* | Payment not captured / bad signature / mismatched payment |
| 403 | `FORBIDDEN`, `PAYMENT_OWNERSHIP`, `ORDER_ITEM_FORBIDDEN`, `VENDOR_NOT_ACTIVE`, `ACCOUNT_DISABLED` | RBAC / ownership violations |
| 404 | `ROUTE_NOT_FOUND`, `NOT_FOUND` | Unknown route or resource (also returned for another user's private resource where hiding existence is preferred) |
| 409 | `INSUFFICIENT_STOCK`, `PRODUCT_UNAVAILABLE`, `RESERVATION_EXPIRED`, `ORDER_NOT_PAYABLE`, `IDEMPOTENCY_KEY_REUSED`*, `VENDOR_APPLICATION_EXISTS`, `CHECKOUT_CONFLICT` | State conflicts |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Unexpected error (request id logged) |
| 503 | `SERVICE_UNAVAILABLE` | Dependency down (e.g. `/health`) |
