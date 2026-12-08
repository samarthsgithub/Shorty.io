# syntax=docker/dockerfile:1

# ---- build: install everything, generate the Prisma client, compile TypeScript ----
FROM node:22-slim AS build
WORKDIR /app
# Prisma's query engine needs OpenSSL
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts tsconfig.json ./
COPY src ./src
# DATABASE_URL is only needed so Prisma's config loads; generate never connects.
RUN DATABASE_URL=postgresql://unused npx prisma generate && npm run build \
 # tsc doesn't copy the native query engine next to the compiled client; do it explicitly
 && cp src/generated/prisma/*.node dist/generated/prisma/ \
 && npm prune --omit=dev

# ---- runtime: only what's needed to run, as a non-root user ----
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./
# Needed by the one-shot `migrate` service (same image, different command)
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node prisma.config.ts docker-start.sh ./

USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
# exec form so SIGTERM reaches Node directly and graceful shutdown runs
CMD ["node", "dist/server.js"]
