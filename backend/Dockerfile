# syntax=docker/dockerfile:1
# Vendora API + workers image. Build from the repository root:
#   docker build -f backend/Dockerfile -t vendora-api .
FROM node:24-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /app

# Install production dependencies for the backend workspace only (lockfile is committed).
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci --omit=dev --workspace backend --include-workspace-root=false && npm cache clean --force

COPY backend ./backend
RUN mkdir -p /app/backend/uploads && chown -R node:node /app

WORKDIR /app/backend
USER node
EXPOSE 4000

# Liveness probe uses the /health endpoint (returns 503 when MongoDB is down).
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/health >/dev/null 2>&1 || exit 1

CMD ["node", "src/server.js"]
