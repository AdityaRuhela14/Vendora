# Deployment Guide

Vendora ships with two supported deployment shapes:

1. **Docker Compose** (single host, production-like) — `docker-compose.yml` + `backend/Dockerfile` + `frontend/Dockerfile` + `frontend/nginx.conf`.
2. **Managed services** — build `frontend/dist` and deploy it to a static host/CDN, run the backend `node backend/src/server.js` and `node backend/src/workers/index.js`, and point the web tier's reverse proxy at the API.

> **Verification status:** Docker was not available in the delivery environment, so the Dockerfiles, nginx config and compose file have **not been built or run** locally. CI contains a `docker` job that builds both images. Treat the first `docker compose up --build` as the smoke test.

---

## 1. Environment variables

Copy `.env.example` to `.env` and replace every placeholder. Backend variables are read by `backend/src/config/env.js` (root `.env` first, then `backend/.env`; real process env always wins). Frontend variables are documented in `frontend/.env.example` and baked in at build time.

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | prod | `development` | Set `production` in deployments. Enables `COOKIE_SECURE` default and disables the mock payment driver. |
| `PORT` | no | `4000` | API listen port |
| `MONGODB_URI` | prod | local replica set | **Must be a replica set** (`?replicaSet=rs0` or Atlas). Transactions are required. |
| `REDIS_URL` | no | `redis://127.0.0.1:6379` | BullMQ + Socket.IO adapter + health checks |
| `JWT_SECRET` | prod | dev/test only | ≥ 32 random characters. Server exits when missing/short in production. |
| `JWT_EXPIRES_IN` | no | `7d` | Session lifetime |
| `COOKIE_SAME_SITE` / `COOKIE_SECURE` | prod | `lax` / `true` in prod | Use `none` + `true` only when the SPA is on a different site over HTTPS |
| `CLIENT_URL` / `CORS_ORIGINS` | prod | `http://localhost:5173` | Public URL of the web app; comma-separated CORS allow-list |
| `TRUST_PROXY` | prod | `1` | Number of reverse-proxy hops in front of the API |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | for live payments | empty | Razorpay credentials. Without them checkout/payment endpoints return a configuration error; no fake success. |
| `RAZORPAY_WEBHOOK_SECRET` | for webhooks | empty | Shared secret configured on the Razorpay webhook |
| `PAYMENT_CURRENCY` | no | `INR` | Must match the provider order currency |
| `STORAGE_DRIVER` | no | `local` | `local` (container volume) or `cloudinary` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | for Cloudinary | empty | Required when `STORAGE_DRIVER=cloudinary` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | for email | empty | When SMTP is not configured, emails are logged instead of sent |
| `UPLOAD_DIR` | no | `backend/uploads` | Local upload directory (mounted volume in Compose) |
| `INLINE_WORKERS` | worker only | `false` | Run BullMQ workers inside the API process (dev convenience). Keep `false` in production and run the worker service. |
| `ENABLE_SWEEPER` | worker | `true` | Periodic reservation-expiry sweep. Owned by the worker process so it runs once per deployment. |
| `LOG_LEVEL` | no | `info` | Pino level |
| `RATE_LIMIT_DISABLED` | never in prod | `false` | Relaxes rate limits for automated tests |
| `PAYMENT_TEST_DRIVER` | **never in prod** | unset | `mock` enables the in-memory test double in non-production only. `NODE_ENV=production` ignores/refuses it. |

Frontend build variables: `VITE_API_URL` (default `/api/v1`), `VITE_SOCKET_URL` (default `/`). Keep both same-origin so cookies remain first-party.

---

## 2. Docker Compose

```bash
cp .env.example .env
# edit .env: JWT_SECRET, RAZORPAY_*, STORAGE_DRIVER/CLOUDINARY_*, SMTP_*, CLIENT_URL/CORS_ORIGINS

docker compose up --build -d
docker compose logs -f api worker
```

| Service | Image | Port | Notes |
| --- | --- | --- | --- |
| `mongo` | `mongo:7` | 27017 | Single-node replica set `rs0`; healthcheck initiates the set on first boot. Data in `mongo-data` volume. |
| `redis` | `redis:7-alpine` | 6379 | AOF enabled; `redis-data` volume. |
| `api` | built from `backend/Dockerfile` | 4000 | Runs `scripts/ensureIndexes.js` then `src/server.js`; **no** inline workers, **no** sweeper. |
| `worker` | same image | — | `node src/workers/index.js` with `ENABLE_SWEEPER=true` — queues, outbox relay, sweeper. |
| `web` | built from `frontend/Dockerfile` | **8080** | nginx: serves the SPA and proxies `/api`, `/uploads`, `/socket.io`, `/health` to `api:4000`. |

Open <http://localhost:8080>. For a first demo seed inside the container:

```bash
docker compose exec api node scripts/seed.js   # development/demo data only — never on a real store
```

### Reverse proxy and TLS

Terminate TLS at your load balancer / ingress in front of `web` (port 8080) and set:

- `CLIENT_URL` / `CORS_ORIGINS` to the public HTTPS origin (e.g. `https://shop.example.com`)
- `COOKIE_SECURE=true` (default when `NODE_ENV=production`)
- `TRUST_PROXY` to the number of proxy hops (default `1` for nginx in front of the API)

`frontend/nginx.conf` forwards `X-Forwarded-For`/`X-Forwarded-Proto`, upgrades WebSocket connections on `/socket.io/`, serves fingerprinted assets with immutable caching and falls back to `index.html` for client-side routes.

---

## 3. Managed-service deployment

1. **MongoDB Atlas / replica set** — create the cluster, use a `mongodb+srv://…` URI (Atlas is a replica set).
2. **Redis** — managed Redis or a private instance; set `REDIS_URL`.
3. **API service** — build with `backend/Dockerfile` (or `npm ci --omit=dev --workspace backend` and run `node backend/src/server.js` from `/app/backend`). Set all production env vars. Start command: `node scripts/ensureIndexes.js && node src/server.js`.
4. **Worker service** — same image, command `node src/workers/index.js`, `ENABLE_SWEEPER=true`, `INLINE_WORKERS=false`. Scale API and worker independently.
5. **Web** — build with `frontend/Dockerfile` or `npm run build` and upload `frontend/dist` to a CDN/static host with SPA fallback. If the web tier and API are on different origins, set `VITE_API_URL`/`VITE_SOCKET_URL` at build time, add the web origin to `CORS_ORIGINS`, and use `COOKIE_SAME_SITE=none` + `COOKIE_SECURE=true` (or expose the API under the same domain via a reverse proxy, which is simpler and recommended).
6. **Payments** — configure Razorpay key id/secret. In the Razorpay dashboard add a webhook to `https://<api-host>/api/v1/webhooks/razorpay` with the events you handle (`payment.captured`, `payment.failed`, `order.paid`, refund events) and set the same secret as `RAZORPAY_WEBHOOK_SECRET`.
7. **Health checks** — API: `GET /health` (200 healthy, 503 when MongoDB is down); web: `GET /healthz` (nginx static 200) or proxied `/health`.

---

## 4. Production checklist

- [ ] `NODE_ENV=production`, strong unique `JWT_SECRET` (≥ 32 chars), `COOKIE_SECURE=true`.
- [ ] `PAYMENT_TEST_DRIVER` unset; `RAZORPAY_*` live/test keys and webhook secret configured; webhook endpoint registered and verified with a test event.
- [ ] `STORAGE_DRIVER=cloudinary` (or a persistent volume for `UPLOAD_DIR`); uploads volume is backed up.
- [ ] SMTP credentials configured (or explicit acceptance that emails are only logged).
- [ ] MongoDB is a replica set with authentication, backups and alerts; Redis has persistence/auth or is on a private network.
- [ ] Exactly one logical sweeper: worker service running `ENABLE_SWEEPER=true`, API `INLINE_WORKERS=false`.
- [ ] `TRUST_PROXY` matches the real proxy topology; rate limits reachable through the proxy (`X-Forwarded-For` set by nginx).
- [ ] Indexes synchronised (`npm run indexes` / `scripts/ensureIndexes.js`).
- [ ] No demo seed data in production databases.
- [ ] Logs (Pino JSON) shipped to your log platform; `/health` monitored.
- [ ] CI green on the deployment commit; database migrations/backups taken before upgrades.

---

## 5. Operations notes

- **Scaling**: API and worker processes are stateless (uploads via Cloudinary or shared volume). Socket.IO fan-out works across API replicas through the Redis adapter. BullMQ jobs are keyed by order id so duplicate scheduling is harmless.
- **Rate limiting**: express-rate-limit currently uses its in-memory store per process; behind multiple API replicas limits are per-instance. Move the limiter store to Redis before relying on it as a hard security control at scale (not implemented in this delivery).
- **Reservation sweeper**: the delayed BullMQ job is the primary mechanism; the periodic sweep (`SWEEPER_INTERVAL_MS`, default 30 s) is the durable fallback if a delayed job is lost.
- **Graceful shutdown**: the API closes the HTTP server, sockets, workers, queues, Redis and MongoDB on SIGTERM/SIGINT (15 s force timeout).
- **Backups**: MongoDB (`mongodump`/Atlas snapshots) is the source of truth; Redis only holds queues, adapters and rate-limit state and can be rebuilt (pending reservation expiry is recovered by the sweeper).
- **Rollbacks**: frontend is static and can be rolled back independently; backend changes that touch schemas should remain additive / backward compatible because old and new API instances can overlap during a rolling deploy.
