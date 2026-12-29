# Vendora Database Design

MongoDB accessed through Mongoose. **A replica set is mandatory** — checkout, reservation release/commit, payment confirmation, webhook processing and refunds rely on multi-document transactions.

- Database name: `vendora` (dev / prod), `vendora_test` (Vitest), `vendora_e2e` (Playwright). Test helpers refuse to drop any database whose name does not end with `_test` / `_e2e`.
- All money fields are **integers in paise**; rates such as `taxRate` / `commissionRate` are percentages stored as numbers, applied with integer rounding in `utils/pricing.js`.
- Indexes are declared in the schemas and synchronised by `npm run indexes` (`backend/scripts/ensureIndexes.js`). In the seeded dev database this creates **126 indexes across 21 collections**.
- Every document has `createdAt` / `updatedAt` timestamps (unless noted).

---

## Collections (21 models)

### Identity and access

| Collection | Purpose | Key fields | Important indexes |
| --- | --- | --- | --- |
| `users` | Accounts for customers, vendors and admins | `name`, `email` (lowercase), `passwordHash` (never selected by default), `role: customer\|vendor\|admin`, `status: active\|disabled`, `phone`, `lastLoginAt` | `email` unique; `role`; `status`; `createdAt` |
| `addresses` | Saved shipping addresses (owned by a user) | `user`, `label`, `fullName`, `phone`, `line1`, `line2`, `city`, `state`, `postalCode`, `country`, `isDefault` | `user`; `{ user, isDefault, createdAt }` |
| `audit_logs` | Append-only trail of sensitive/admin actions | `actor`, `actorRole`, `action`, `entityType`, `entityId`, `metadata`, `ip`, `userAgent`, `requestId` | `actor`; `action`; `createdAt`; `{ entityType, entityId, createdAt }` |

### Vendors and catalogue

| Collection | Purpose | Key fields | Important indexes |
| --- | --- | --- | --- |
| `vendors` | Store profile and approval state. Also holds pending/rejected applications until approval | `user` (owner), `businessName`, `slug`, `description`, contact + address, `gstin`, `categories[]`, `status: pending\|approved\|rejected\|suspended`, `rejectionReason`, `suspensionReason`, `commissionRate`, approval/suspension metadata | `user` unique; `slug` unique; `status`; `{ status, createdAt }`; text index on `businessName` |
| `categories` | Marketplace taxonomy | `name`, `slug`, `description`, `imageUrl`, `parent`, `isActive`, `sortOrder` | `name` unique; `slug` unique; `{ isActive, sortOrder, name }` |
| `products` | Vendor listings with moderation state and denormalised stats | `vendor`, `category`, `name`, `slug`, `description`, `brand`, `images[{ url, publicId, alt }]`, `tags[]`, `status: draft\|published\|archived`, `moderationStatus: pending\|approved\|flagged\|rejected`, `moderationNote`, `minPrice`, `maxPrice`, `totalStock`, `soldCount`, `ratingAverage`, `ratingCount`, `publishedAt` | `slug` unique; `vendor`; `category`; text index on `{ name, description, brand, tags }`; compound browse indexes `{ status, moderationStatus, category, createdAt }`, `{ status, moderationStatus, minPrice }`, `{ status, moderationStatus, ratingAverage }` |
| `skus` | Purchasable variants and the inventory ledger | `product`, `vendor`, `code`, `title`, `attributes` (Map), `price`, `compareAtPrice`, `stock` (on hand), `reserved` (held by pending orders), `lowStockThreshold`, `isActive` | `code` unique; `product`; `vendor`; `{ product, isActive }`; `{ vendor, stock }` |
| `reviews` | Verified-buyer product reviews | `product`, `customer`, `vendor`, `order`, `orderItem`, `rating`, `title`, `comment`, `status: pending\|approved\|rejected`, `verifiedPurchase`, `adminNote` | `orderItem` unique (one review per purchased line); `{ product, status, createdAt }`; `status` |
| `coupons` | Discount definitions | `code`, `description`, `type: percent\|fixed`, `value`, `maxDiscount`, `minOrderAmount`, `scope: all\|vendor\|category`, `vendorIds[]`, `categoryIds[]`, `usageLimit`, `perUserLimit`, `usedCount`, `startsAt`, `expiresAt`, `isActive`, `createdBy` | `code` unique; `{ isActive, expiresAt }` |
| `coupon_redemptions` | Usage ledger backing per-user and total limits | `coupon`, `user`, `order`, `discountAmount`, `status: redeemed\|released`, `redeemedAt`, `releasedAt` | `order` unique; `{ coupon, user, status }` |
| `settings` | Singleton platform configuration (`key: 'platform'`) | `platformName`, `supportEmail`, `announcement`, `flatShippingFee`, `freeShippingThreshold`, `defaultCommissionRate`, `defaultTaxRate`, `reservationMinutes`, `returnWindowDays`, `currency`, `maintenanceMode` | `key` unique |

### Cart, orders, inventory and payments

| Collection | Purpose | Key fields | Important indexes |
| --- | --- | --- | --- |
| `carts` | One persistent cart per customer | `user`, `items[{ sku, product, vendor, quantity, unitPrice, addedAt }]` | `user` unique |
| `orders` | Checkout aggregate owned by the customer | `orderNumber`, `customer`, `status: pending_payment\|paid\|cancelled\|expired\|refunded\|partially_refunded`, `paymentStatus: pending\|paid\|failed\|refunded\|partially_refunded`, `subtotal`, `discountTotal`, `taxTotal`, `shippingTotal`, `grandTotal`, `refundedTotal`, `currency`, `couponCode`, `couponId`, `groups[{ _id, vendor, vendorName, subtotal, discountTotal, taxTotal, shippingTotal, total, commissionTotal, vendorPayout, status, carrier, trackingNumber, trackingUrl, timeline[] }]`, `shippingAddress` (snapshot), `payment{ providerOrderId, providerPaymentId, method, paidAt }`, `idempotencyKey`, `checkoutFingerprint`, `reservationExpiresAt`, `paidAt`, `cancelledAt`, `expiredAt`, `statusHistory[]` | `orderNumber` unique; **`{ customer, idempotencyKey }` unique**; `{ customer, createdAt }`; `{ groups.vendor, createdAt }`; `{ status, reservationExpiresAt }` (sweeper); `{ groups._id }` |
| `order_items` | Immutable per-vendor line snapshots. Each row is a **shipment item** belonging to one order group | `order`, `groupId`, `vendor`, `customer`, `product`, `sku`, `productName`, `productSlug`, `skuCode`, `skuTitle`, `image`, `unitPrice`, `quantity`, `subtotal`, `discount`, `taxRate`, `taxAmount`, `lineTotal`, `commissionRate`, `commissionAmount`, `vendorPayout`, `status: placed\|processing\|shipped\|delivered\|cancelled\|refunded`, `refundedAmount`, `reviewed` | `order`; `groupId`; `{ order, vendor }`; `{ vendor, status, createdAt }`; `{ product, customer }` |
| `inventory_reservations` | Per-order-item stock holds | `order`, `orderItem`, `sku`, `vendor`, `quantity`, `status: held\|committed\|released`, `expiresAt`, `committedAt`, `releasedAt`, `releaseReason` | `orderItem` unique; `{ status, expiresAt }`; `{ order, status }`; `sku` |
| `payments` | One payment aggregate per order | `order` (unique), `customer`, `provider`, `providerOrderId`, `providerPaymentId`, `lastFailedPaymentId`, `amount`, `currency`, `status`, `method`, `captured`, `signatureVerified`, `verifiedAt`, `failedAt`, `failureReason`, `refundedAmount`, `notes` | `order` unique; `providerOrderId` unique; `providerPaymentId` unique (sparse); `{ status, createdAt }` |
| `webhook_events` | Idempotency ledger for provider webhooks | `eventId` (provider event id), `provider`, `type`, `payload`, `signatureValid`, `status: received\|processed\|failed`, `attempts`, `error`, `processedAt` | `eventId` unique; `{ status, createdAt }`; `{ type, createdAt }` |
| `refunds` | Refund requests and ledger | `order`, `groupId`, `customer`, `vendor`, `payment`, `amount`, `reasonCategory`, `reason`, `status: requested\|approved\|processing\|processed\|rejected\|failed`, `isLatePayment`, `providerRefundId`, `idempotencyKey`, `adminNote`, `processedBy`, `processedAt`, `failureReason` | `providerRefundId` unique (sparse); `idempotencyKey` unique; `{ order, groupId, status }`; `{ status, createdAt }` |
| `disputes` | Customer complaints against an order/group | `order`, `groupId`, `customer`, `vendor`, `subject`, `description`, `status: open\|under_review\|resolved\|rejected`, `resolutionNote`, `resolvedBy`, `resolvedAt` | `{ order, groupId, status }`; `{ status, createdAt }` |
| `notifications` | In-app notifications (fan-out target for realtime) | `user`, `type`, `dedupeKey`, `title`, `message`, `data`, `isRead`, `readAt` | `dedupeKey` unique; `{ user, createdAt }`; `{ user, isRead }` |
| `outbox_events` | Transactional outbox for side effects | `eventType`, `aggregateType`, `aggregateId`, `payload`, `status: pending\|processed\|failed`, `attempts`, `availableAt`, `processedAt`, `error` | `{ status, availableAt, createdAt }` |

---

## Relationships

```
User 1───* Address
User 1───1 Cart ───* items → SKU
User 1───0..1 Vendor (owner) ───* Product ───* SKU
Vendor *───* Category (via Vendor.categories) ; Product *───1 Category

User(customer) 1───* Order ───1 Payment
Order 1───* groups[embedded per vendor] ───* OrderItem (groupId)
OrderItem 1───1 InventoryReservation ───1 SKU
OrderItem 1───0..1 Review
Order 1───* Refund ; Order 1───* Dispute
Coupon 1───* CouponRedemption ───1 Order
User 1───* Notification ; User 1───* AuditLog (actor)
```

Key invariants:

1. `OrderItem` snapshots are never recomputed; all pricing fields are frozen from the checkout transaction.
2. `SKU.reserved ≤ SKU.stock` is maintained by conditional updates using `$expr: { $gte: [{ $subtract: ['$stock', '$reserved'] }, qty] }`; commits/releases increment the counters inside the same transaction as the reservation state change.
3. `{ orderItem }` unique on reservations means a single line can never hold two reservations.
4. `{ customer, idempotencyKey }` unique on orders makes checkout idempotency race-safe: concurrent duplicates collide and the winner is returned. `idempotencyKey` is required on every order (`POST /checkout` assigns a UUID when the header is omitted).
5. `{ eventId }` unique on webhook events guarantees exactly-once processing under concurrent delivery; failed events are re-claimable through a conditional status update.
6. `{ order }` unique on payments and on coupon redemptions means one payment record and one redemption per order.
7. `refund.providerRefundId` and `refund.idempotencyKey` are unique so provider retries cannot double-refund; the service additionally validates `amount ≤ eligible paid amount` before calling the provider.

---

## Acceptance-critical consistency rules

| Requirement | Mechanism |
| --- | --- |
| Final-unit race: exactly one buyer succeeds; stock never negative | Single-document conditional `findOneAndUpdate` on the SKU inside the checkout transaction (`$expr` predicate on `stock - reserved`), rollback on failure |
| Repeated checkout does not duplicate the order | `{ customer, idempotencyKey }` unique index + pre-insert idempotency lookup returning the existing order; `checkoutFingerprint` rejects reusing a key with a different cart |
| Repeated/concurrent webhooks processed once | `webhook_events.eventId` unique insert claim before processing; duplicate → `{ received: true, duplicate: true }` |
| Failed payment never marks an order paid | Verification/webhook requires provider payment `status === 'captured'` with matching order, amount and currency; failures only update `Payment.lastFailedPaymentId`/`failureReason` |
| Expired reservations released once | Delayed job + sweeper both call the idempotent release service, which conditionally flips `held → released` and decrements `SKU.reserved` once in a transaction |
| Refunds never exceed eligible paid amount | Service-level eligibility computation (paid line total − prior refunds) checked under the refund transition; amounts validated against the captured payment; unique provider refund id |

---

## Local MongoDB setup

```bash
mongod --replSet rs0 --port 27018 --bind_ip 127.0.0.1 --dbpath /path/to/vendora-mongo
# first run only
mongosh --port 27018 --eval "rs.initiate({_id:'rs0', members:[{_id:0, host:'127.0.0.1:27018'}]})"
```

The default `MONGODB_URI` is `mongodb://127.0.0.1:27018/vendora?replicaSet=rs0`. A standalone `mongod` on 27017 cannot run the transactional flows; point `MONGODB_URI` at a replica set instead.
