# syntax=docker/dockerfile:1.7
# TG NexoRA TV — Production Multi-Stage Dockerfile (Node.js 22 Slim)
# Zero scratch placeholder, zero devDependencies bloat, built for Cloud Run Gen2 + Startup CPU Boost.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080 \
    HOSTNAME=0.0.0.0 \
    DISABLE_HMR=true \
    GPU_ACCEL_MODE=auto \
    NODE_OPTIONS="--max-old-space-size=4096 --enable-source-maps"

# Production runtime dependencies and compiled frontend assets
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

# Server entrypoint, compatibility shim, runtime backend modules, data seeds, and packaging templates
COPY package.json tsconfig.json server.ts server.js CORE_STREAM_AUTONOMOUS_ENGINE.ts CORE_STREAM_AUTONOMOUS_MASTER.ts ./
COPY src/db ./src/db
COPY src/lib ./src/lib
COPY src/data ./src/data
COPY data ./data
COPY packaging ./packaging
COPY scripts/colab_gpu_worker.py ./scripts/colab_gpu_worker.py

RUN mkdir -p /app/.cache/image-proxy /app/data /app/public/assets/channel-logos/uploads /app/public/assets/channel-logos/captured && chown -R node:node /app

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.ts"]
