# Shorty: a URL shortener built like a production service

[![CI](https://github.com/samarthsgithub/Shorty.io/actions/workflows/ci.yml/badge.svg)](https://github.com/samarthsgithub/Shorty.io/actions/workflows/ci.yml)

Shorten links, pick custom aliases, and see who clicks. The interesting part isn't the happy path. It's the redirect hot path (cached, rate-limited, and tracked without slowing it down), correctness under concurrency, and the operational basics around it.

**Stack:** Node.js · Express 5 · TypeScript · PostgreSQL · Prisma · Redis · Next.js 15 · Tailwind · Docker · GitHub Actions · Vitest

## Run it

```bash
# Everything in containers (API, web, Postgres, Redis, migrations):
docker compose --profile app up --build
#   web  -> http://localhost:3000
#   api  -> http://localhost:4000   (GET /health)

# Or develop locally with only the databases in Docker:
docker compose up -d postgres redis
cd backend  && cp .env.example .env && npm ci && npx prisma migrate deploy && npm run dev
cd frontend && cp .env.example .env.local && npm ci && npm run dev
```
Set a real `JWT_SECRET` (32+ chars) for anything beyond local use. The compose default is for development only.

## Deploy
Free-tier MVP on Neon (Postgres), Render (API, Redis) and Vercel (web): see [docs/DEPLOY.md](docs/DEPLOY.md). The Render side is defined in [`render.yaml`](render.yaml).

## Architecture
Full diagrams (request pipeline, redirect/create/analytics/auth flows, data model, deployment) and a **map of which files implement what**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
flowchart LR
    B[Browser] -->|Next.js UI| W[Web :3000]
    B -->|"POST /api/links, /api/auth/*"| A
    B -->|"GET /:code (302)"| A

    subgraph A["API (Express, stateless)"]
        direction TB
        MW["helmet · CORS · rate limit"] --> R[routes] --> C[controllers] --> S[services]
        REC[click buffer]
    end

    S -->|source of truth| PG[(PostgreSQL)]
    S -->|"cache-aside<br/>link:{code}"| RD[(Redis)]
    REC -.->|"batched insert<br/>every 2s / 500 clicks"| PG
    C -.->|"recordClick() in memory"| REC
```

**Redirect path (`GET /:code`)**: validate the code's shape, then Redis. On a hit, it redirects without touching Postgres. On a miss it reads Postgres, fills the cache (TTL ±10% jitter), and redirects. A click is queued in memory either way, so the redirect never waits on an analytics write. Unknown codes are negative-cached for 30 s. If Redis is down, redirects fall back to Postgres and `/health` reports `degraded`.

**Write path (`POST /api/links`)**: zod validation, self-link and reserved-alias checks, then a random 7-character base62 code from `crypto.randomInt`. Uniqueness is enforced by the database's unique index and retried on collision, which is safe under concurrency (tested with 10 simultaneous requests for one alias).

## Features
- Short links with generated codes or custom aliases (`/my-launch`)
- Accounts: signup/login with scrypt-hashed passwords and JWT bearer tokens; anonymous link creation still works
- Dashboard: list (keyset-paginated), copy, delete, per-link stats
- Click analytics: all-time and per-day clicks (zero-filled series), top referrers (host only; query strings are never stored)
- Redis cache-aside for redirects, with invalidation on create and delete
- Per-IP rate limits (create, redirect, and a stricter one on auth), helmet, restricted CORS, body size limit
- Graceful shutdown (drains requests, flushes buffered clicks), health check, containerised with non-root images and healthchecks

## Design decisions
| Decision | Why |
|---|---|
| Random base62 codes, DB unique constraint + retry | No coordination needed, codes aren't guessable or enumerable, collisions are rare (62^7 ≈ 3.5T) and handled safely |
| Redis cache-aside, not write-through | Only links that are actually visited get cached; the cache can disappear without any data loss |
| Cache failures degrade to a miss | Redis is an optimisation, never a dependency (fail-fast client, 200 ms command timeout) |
| Clicks buffered in memory and batch-inserted | One INSERT instead of up to 500, and zero DB latency on the redirect. **Trade-off:** a hard crash can lose up to ~2 s of clicks. Exact counting would need a durable queue (Redis Streams/Kafka) |
| 302, not 301 | A 301 is cached by browsers, so repeat clicks would never reach the server to be counted, and deleted links would keep redirecting |
| Keyset pagination (`id < cursor`) | Stays fast on large tables, unlike `OFFSET`, and is stable while rows are being added |
| Login errors identical for unknown user / wrong password, dummy hash for unknown users | No account enumeration via message or timing |
| JWT algorithm pinned to HS256 | Rejects `alg=none` and algorithm-confusion attacks (covered by a test) |
| Migrations as a separate one-shot service | Several API replicas never race to migrate |

## Performance
Redirect throughput, 50 connections, 1,000 links, 80/20 traffic skew, single Node process, everything on one laptop:

| | No cache | Redis cache |
|---|---|---|
| Requests/s (3 clean runs) | ~3,800 | ~5,200–5,300 (**+35–41%**) |
| p50 latency | 12 ms | 8 ms |
| Cache hit rate | n/a | ~98% |

Per lookup Redis is ~2× faster than Postgres via Prisma, but most of a request's cost is elsewhere, so the end-to-end gain is smaller. The database here is local, so a remote database should widen the gap, but that is **not measured**. Full methodology, all runs (including one where the cache lost), and caveats: [docs/BENCHMARK.md](docs/BENCHMARK.md). Reproduce with `npm run benchmark` in `backend/`.

## API
| Method | Path | Auth | |
|---|---|---|---|
| POST | `/api/auth/signup`, `/api/auth/login` | – | returns `{ user, token }` |
| GET | `/api/auth/me` | ✔ | current user |
| POST | `/api/links` | optional | `{ longUrl, customAlias? }` → link with `shortUrl` |
| GET | `/api/links?limit=&cursor=` | ✔ | your links, newest first |
| DELETE | `/api/links/:id` | ✔ | 404 if it isn't yours |
| GET | `/api/links/:id/stats?days=` | ✔ | totals, daily series, top referrers |
| GET | `/:code` | – | 302 redirect (`X-Cache: HIT\|MISS`) |
| GET | `/health/live` | – | liveness only, touches no dependencies (for uptime monitors) |
| GET | `/health` | – | readiness: `{ status, db, cache }` |

## Testing
`cd backend && npm test`: 97 tests (unit + integration against real Postgres and Redis): concurrency, ownership/authorization, cache hit/miss/invalidation, Redis-down fallback, rate limiting, JWT attacks, click buffering. CI runs typecheck, build and tests with Postgres and Redis service containers, builds the frontend, and builds the Docker images.

## Known limitations and future work
- Clicks can be lost on a hard crash (see above). A durable queue would fix that.
- No refresh tokens, logout/revocation, email verification or password reset; JWTs last 7 days and live in `localStorage` (an httpOnly cookie plus CSRF protection would be safer).
- A hot key expiring can cause a brief stampede on Postgres (request coalescing would fix it).
- Rate limiting is in-memory per instance; running several API replicas needs a Redis-backed store.
- At much larger scale: read replicas, partitioning `ClickEvent` by time, a CDN in front of redirects, and a key-generation service instead of random codes.
- Not tested: multiple API instances, a remote database, long soak runs.
