# Redirect benchmark: Postgres only vs Redis cache

Reproduce: `docker compose up -d && cd backend && npm run build && npm run benchmark`
(`backend/scripts/benchmark.sh`). It runs against the **test** database and Redis DB 2, so dev data is untouched.

## Setup
- Endpoint: `GET /:shortCode` (302 redirect), the hot path of the service
- Load: [autocannon](https://github.com/mcollina/autocannon), 50 connections, 10 s per run
- Data: 1,000 links; traffic is skewed like real traffic, with 80% of requests going to the hottest 20% of codes
- Server: compiled build (`node dist/server.js`), `NODE_ENV=production`, single Node process, with every request recording a click
- Machine: Apple M-series laptop, 8 cores, Node 20. The load generator, app, Postgres and Redis all run on the same machine, so absolute numbers are conservative and noisy
- The redirect rate limit is raised for the benchmark server only. Otherwise it would cap load at 300 req/min

## Results

| Run | No cache (req/s) | Redis cache (req/s) | Change | p50 latency (no cache -> cache) | p99 latency (no cache -> cache) |
|---|---|---|---|---|---|
| 1 | 3,547 | 3,000 | -15% | 12 ms -> 11 ms | 31 ms -> 93 ms |
| 2 | 3,792 | 5,206 | **+37%** | 12 ms -> 8 ms | 24 ms -> 25 ms |
| 3 | 3,761 | 5,295 | **+41%** | 12 ms -> 8 ms | 26 ms -> 23 ms |
| 4 | 2,645 | 3,559 | **+35%** | 15 ms -> 10 ms | 88 ms -> 65 ms |

Cache hit rate (from Redis `keyspace_hits` / `keyspace_misses`): about **98%** (e.g. 56,279 hits / 1,032 misses). Misses are essentially the first request for each of the 1,000 codes.

Run 1 is kept on purpose: it was the first run after a cold start, with a noisy machine (max latency 1.1 s), and it shows the cache *losing*. Runs 2-4 were repeated back to back and agree with each other.

## What this does and doesn't show
- **Per lookup, Redis is about 2x faster** than Postgres through Prisma (0.28 ms vs 0.54 ms sequential; about 45k vs 28k ops/s at 50 concurrent).
- **End to end the gain is about 35-40%, not 2x**, because most of a request's cost is not the lookup: Express, helmet, rate limiting, logging, click recording, and the load generator competing for the same CPU.
- **This is a best case for the database.** Postgres is on localhost (no network hop), the table is tiny, and nothing else is querying it. With a remote database (typically 1-5 ms per round trip), a larger table, or a busy primary, the gap grows, because the cache removes a network round trip and a database connection from every request. That has not been measured here and should not be assumed.
- The cache also protects Postgres: at about 98% hits, the database sees roughly 2% of redirect reads.
- Not tested: multiple app instances, a remote database, cold-cache stampedes, or sustained runs longer than 10 s.
