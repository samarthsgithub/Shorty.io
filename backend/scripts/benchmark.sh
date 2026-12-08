#!/usr/bin/env bash
# Compares the redirect endpoint with and without the Redis cache.
# Uses the TEST database and Redis DB 2 so development data is never touched.
# Requires: docker compose up -d (Postgres on 5433, Redis on 6379), npm run build.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT=4100
CODES=${1:-1000}
SECS=${2:-10}
export NODE_ENV=production PORT BASE_URL="http://localhost:$PORT"
export DATABASE_URL="postgresql://postgres:postgres@localhost:5433/url_shortener_test?schema=public"
export JWT_SECRET="benchmark-secret-benchmark-secret-123456"
# Benchmark-only: the limiter would otherwise cap load at 300 req/min per IP.
export RATE_LIMIT_REDIRECT_PER_MIN=100000000 RATE_LIMIT_CREATE_PER_MIN=100000000

npx prisma migrate deploy >/dev/null 2>&1
run() {
  local label=$1 redis=$2
  REDIS_URL="$redis" node dist/server.js >/dev/null 2>&1 &
  local pid=$!
  sleep 2
  echo "== $label"
  node scripts/benchmark.mjs "http://localhost:$PORT" "$CODES" "$SECS" 50
  kill -TERM $pid; wait $pid 2>/dev/null || true
}

run "no cache (Postgres every request)" ""
docker compose exec -T redis redis-cli -n 2 flushdb >/dev/null
docker compose exec -T redis redis-cli config resetstat >/dev/null
run "Redis cache" "redis://localhost:6379/2"
echo "redis hit/miss counters:"
docker compose exec -T redis redis-cli info stats | grep -E 'keyspace_(hits|misses)' | tr -d '\r'
run_summary=1
