# Vendora

A production-oriented, multi-vendor e-commerce marketplace built entirely in JavaScript.

- **Backend** — Node.js, Express 5 (ES modules), MongoDB replica set + Mongoose, Redis, BullMQ, Socket.IO, Zod, JWT cookies + CSRF, Razorpay, Cloudinary/local uploads, Nodemailer, Pino, Swagger/OpenAPI.
- **Frontend** — React 19, Vite 8, React Router 7, TanStack Query, Zustand, React Hook Form + Zod, Tailwind CSS v4, Recharts, Socket.IO client, Lucide icons.
- **Quality** — Vitest + Supertest unit/integration/security/acceptance suites and a Playwright end-to-end suite (isolated database, test-only mock payment provider).

See [`docs/REPORT.md`](docs/REPORT.md) for the honest status: what was executed and passed, what was not executed, and which external integrations remain unverified.

---

## Repository layout

```
.
├── backend/                 Express API, workers, models, services, tests, seed scripts
│   ├── scripts/             seed.js, ensureIndexes.js
│   ├── src/
│   │   ├── config/          env, db, redis, logger, swagger
│   │   ├── constants/       shared enums and status labels
│   │   ├── controllers/     HTTP handlers
│   │   ├── jobs/            BullMQ queues, scheduler helpers
│   │   ├── middleware/      auth, CSRF, rate limit, validation, errors, uploads
│   │   ├── models/          Mongoose schemas (21 models)
│   │   ├── routes/          versioned REST routes
│   │   ├── services/        pricing, checkout, payments, inventory, refunds, analytics…
│   │   ├── sockets/         Socket.IO gateway with Redis adapter
│   │   ├── utils/           ApiError, pricing engine, helpers
│   │   ├── validators/      Zod schemas
│   │   ├── workers/         BullMQ worker entrypoint + in-process runner
│   │   ├── app.js           Express app factory
│   │   └── server.js        HTTP server bootstrap + graceful shutdown
│   └── tests/               Vitest suites (unit, integration, security, acceptance)
├── frontend/                React SPA (customer storefront, vendor studio, admin console)
│   ├── nginx.conf           production reverse proxy + SPA fallback
│   └── src/
├── e2e/                     Playwright specs + isolated stack bootstrap
├── docs/                    API, architecture, database, deployment, testing, report
├── .github/workflows/ci.yml GitHub Actions CI
├── docker-compose.yml       mongo (replica set), redis, api, worker, web
├── playwright.config.js
└── package.json             npm workspaces root
```

---

## Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | ≥ 20.11 (developed on 26.x, CI on 24) | npm workspaces |
| MongoDB | ≥ 6 (developed on 9.0) | **must run as a replica set** — checkout, stock reservation and webhook processing use multi-document transactions |
| Redis | ≥ 7 | queues, Socket.IO adapter, health checks |
| Docker (optional) | Compose v2 | only for the containerised stack; not required for local dev |

---

## Quick start (local development)

```bash
# 1. Install all workspaces
npm install

# 2. Start a single-node MongoDB replica set and Redis (examples — use your own service manager if preferred)
mongod --replSet rs0 --port 27018 --bind_ip 127.0.0.1 --dbpath /path/to/mongo-data
#   first time only, initiate the set:
#   mongosh --port 27018 --eval "rs.initiate({_id:'rs0', members:[{_id:0, host:'127.0.0.1:27018'}]})"
redis-server --port 6379

# 3. (Optional) configure environment — defaults work for local dev
cp .env.example .env

# 4. Seed the demo marketplace (idempotent upserts)
npm run seed

# 5. Run API (:4000) + worker + web (:5173)
npm run dev
#    or API + web only:  npm run dev:web
```

Open <http://localhost:5173>. The Vite dev server proxies `/api`, `/uploads` and `/socket.io` to `http://localhost:4000`, so cookies stay first-party.

API docs: <http://localhost:4000/api/docs> (Swagger UI) · raw spec at `/api/docs.json` · health at `/health`.

### Local mock payments

Without Razorpay keys, a **test-only** mock payment provider can be used in non-production environments:

```bash
# .env
PAYMENT_TEST_DRIVER=mock
```

Checkout then exposes a simulated payment sheet (capture / fail / underpaid). The provider is refused when `NODE_ENV=production`, never reports real success, and the simulator endpoint `POST /payments/test-simulate` returns 404 unless the mock provider is active. The Playwright suite uses this provider exclusively. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#payments).

### Seeded demo accounts (development only)

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@vendora.test` | `Admin@12345` |
| Customer | `customer@vendora.test` | `Customer@12345` |
| Approved vendor | `aranya@vendora.test` (also `lumen@`, `terra@`, `bloom@`) | `Vendor@12345` |
| Pending vendor applicant | `pending@vendora.test` | `Vendor@12345` |

Coupons: `WELCOME10` (10% off, min ₹999), `FESTIVE500` (flat ₹500 off, min ₹2,999), `LUMEN15` (15% off Lumen & Co.). Seed data also includes 8 categories, 4 approved vendors and 17 products / 27 SKUs.

---

## Scripts (run from the repository root)

| Script | What it does |
| --- | --- |
| `npm run dev` | API (`--watch`) + dedicated worker + Vite dev server |
| `npm run dev:web` | API + Vite dev server only |
| `npm run seed` | Seed / upsert demo data (`backend/scripts/seed.js`) |
| `npm run indexes` | Synchronise all Mongoose indexes (`backend/scripts/ensureIndexes.js`) |
| `npm test` | Backend Vitest suites (unit, integration, security, acceptance) |
| `npm run test:unit` / `test:integration` | Focused backend subsets |
| `npm run test:e2e` | Playwright E2E against an isolated `vendora_e2e` database + mock payments |
| `npm run lint` | Frontend ESLint (`--max-warnings=0`) |
| `npm run build` | Frontend production build |
| `npm start` | Start the API without watch (`node backend/src/server.js`) |
| `npm run worker` | Start the standalone BullMQ worker |

---

## Architecture at a glance

- **Server-authoritative money.** All amounts are integer paise. Pricing (coupons, GST, per-vendor shipping, totals, commission, payouts) is computed only on the server by `backend/src/utils/pricing.js`; customer responses never include commission or payout fields.
- **Atomic multi-vendor checkout.** One transaction validates the cart, reserves each SKU with conditional `findOneAndUpdate` (`available >= qty`), snapshots the order into per-vendor `OrderItem` groups and creates the pending `Order` + `Payment`. A final-unit race lets exactly one buyer win; stock never goes negative.
- **Idempotent checkout.** `Idempotency-Key` header per customer; repeating the same key returns the original order instead of creating a duplicate.
- **Payments.** Razorpay order is created after commit. Verification and webhooks fetch the payment from the provider and check order id, amount, currency and `captured` status before marking anything paid. Late captures after reservation expiry are recorded for a full refund without touching stock.
- **Webhook ledger.** Raw-body HMAC is verified before any database write; event ids are claimed in a unique `WebhookEvent` ledger so duplicate/concurrent deliveries are processed once.
- **Reservations.** Pending orders hold stock until the reservation window (default 15 minutes). A delayed BullMQ job plus periodic sweeper releases expired reservations exactly once via conditional state transitions.
- **Refunds.** Eligibility is bounded by the paid amount per order item; approvals/refunds can never exceed what was captured.
- **Realtime.** Socket.IO with the Redis adapter emits order/notification updates per authenticated user.
- **Frontend.** Three surfaces share one design system: editorial storefront (warm ivory / forest green / terracotta, Fraunces + Inter), vendor studio and admin console, with route guards and `VendorGate`.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DATABASE.md](docs/DATABASE.md) · [docs/API.md](docs/API.md).

---

## Testing

```bash
npm test                 # Vitest: 10 files / 119 tests (unit, integration, security, acceptance)
npm run lint             # ESLint, zero warnings
npm run build            # Vite production build
npm run test:e2e         # Playwright E2E (needs free ports 4000 + 5173)
```

The E2E configuration starts its own API and web server, drops and re-seeds only the `vendora_e2e` database, and uses the mock payment provider. Stop any running `npm run dev` first. See [docs/TESTING.md](docs/TESTING.md).

---

## Docker

```bash
cp .env.example .env    # set JWT_SECRET and real Razorpay / Cloudinary / SMTP values
docker compose up --build
```

Services: `mongo` (single-node replica set), `redis`, `api` (applies indexes, no inline workers), `worker` (queues + reservation sweeper), `web` (nginx serving the SPA and reverse-proxying `/api`, `/uploads`, `/socket.io`, `/health`). Web is on <http://localhost:8080>. Configuration is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

> The Dockerfiles, nginx config and compose file were authored but not built in this environment (no Docker daemon available). CI includes a Docker image build job.

---

## Documentation

- [docs/API.md](docs/API.md) — conventions, authentication, endpoint reference, webhooks, errors
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, checkout/payment/inventory flows, security, frontend
- [docs/DATABASE.md](docs/DATABASE.md) — collections, relationships, indexes, consistency rules
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — environment variables, Docker, production checklist, scaling
- [docs/TESTING.md](docs/TESTING.md) — how to run each suite and what each acceptance test proves
- [docs/REPORT.md](docs/REPORT.md) — final delivery report (passed / failed / untested / blockers)
