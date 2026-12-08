#!/bin/sh
# Container start script for hosts that can't run a separate migrate job (e.g. Render free tier).
# 1) apply pending migrations, 2) start the API.
set -e

# Neon's pooled URL (PgBouncer) doesn't support the locks `prisma migrate` takes, so
# migrations use DIRECT_URL when it is set; the app itself keeps using DATABASE_URL.
if [ -n "$DIRECT_URL" ]; then
  DATABASE_URL="$DIRECT_URL" npx prisma migrate deploy
else
  npx prisma migrate deploy
fi

# exec: Node becomes PID 1's replacement, so SIGTERM reaches it and graceful shutdown works
exec node dist/server.js
