# Architecture

Shorty is a three-tier web app: a Next.js frontend, a stateless Express API, and two data stores (Postgres as the source of truth, Redis as a cache). This document shows how the pieces fit together and, for every concern, **which files implement it**.

Contents: [1. System overview](#1-system-overview) · [2. Backend request pipeline](#2-backend-request-pipeline) · [3. Key flows](#3-key-flows) · [4. Data model](#4-data-model) · [5. Frontend](#5-frontend) · [6. Deployment](#6-deployment) · [7. Where is X implemented?](#7-where-is-x-implemented) · [8. Repository map](#8-repository-map)

---

## 1. System overview

```mermaid
flowchart LR
    U([User's browser])

    subgraph Vercel
        W["Next.js web app<br/>(UI only)"]
    end

    subgraph Render
        A["Express API<br/>(stateless)"]
        R[("Redis<br/>cache")]
    end

    subgraph Neon
        P[("PostgreSQL<br/>source of truth")]
    end

    UR([UptimeRobot])

    U -->|"page loads"| W
    U -->|"fetch: /api/auth/*, /api/links/*<br/>(Bearer JWT)"| A
    U -->|"GET /:code (short link click)"| A
    A -->|"cache-aside<br/>link:code"| R
    A -->|"reads, writes,<br/>batched click inserts"| P
    UR -->|"GET /health/live<br/>every 5 min"| A
```

Two traffic patterns share the API, and they are treated very differently:

| | Write path | Read path (redirect) |
|---|---|---|
| Endpoint | `POST /api/links` | `GET /:shortCode` |
| Volume | low | high, the hot path |
| Optimised with | validation, unique index | Redis cache, in-memory click buffer |
| Rate limit | 10 / min / IP | 300 / min / IP |

---

## 2. Backend request pipeline

Every request passes through the same layers. Each layer has one job.

```mermaid
flowchart TD
    REQ([HTTP request]) --> SEC["Security middleware<br/>helmet, CORS, 10 KB body limit"]
    SEC --> LOG[Request logging<br/>morgan]
    LOG --> ROUTE{Route}

    ROUTE -->|"/health/*"| HC[health controller]
    ROUTE -->|"/api/auth/*"| RL1[auth rate limiter] --> AC[auth controller]
    ROUTE -->|"/api/links/*"| RL2[create rate limiter] --> AU["auth middleware<br/>optional / required"] --> LC[link controller]
    ROUTE -->|"/:shortCode"| RL3[redirect rate limiter] --> RC[redirect controller]

    AC --> V1[zod validation] --> AS[auth service]
    LC --> V2[zod validation] --> LS["link service<br/>stats service"]
    RC --> CACHE[linkCache] --> DB
    RC -.->|recordClick| CB[click buffer]
    LS --> DB[("Prisma → Postgres")]
    AS --> DB
    LS --> CACHE
    CB -.->|batched insert| DB

    HC --> DB
    HC --> CACHE

    ERR["Central error handler<br/>AppError → status, unknown → 500"]
    AC -.->|throws| ERR
    LC -.->|throws| ERR
    RC -.->|throws| ERR
```

**Layering rule:** routes only map URLs to controllers; controllers handle HTTP (parse and validate input, choose status codes); services hold business logic; `lib/` holds reusable building blocks (cache, hashing, code generation). Errors are thrown as `AppError` and converted to JSON responses in one place.

---

## 3. Key flows

### 3.1 Redirect (`GET /:shortCode`): the hot path

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant API as Redirect controller
    participant R as Redis
    participant PG as Postgres
    participant Buf as Click buffer

    B->>API: GET /abc123
    API->>API: code matches ^[A-Za-z0-9_-]{3,32}$ ?
    alt invalid shape (e.g. /favicon.ico)
        API-->>B: 404 (no cache or DB touched)
    end
    API->>R: GET link:abc123
    alt hit
        R-->>API: "id|https://long.url"
        API->>Buf: recordClick (memory only)
        API-->>B: 302 Location: long URL (X-Cache: HIT)
    else cached "not found"
        R-->>API: __NOT_FOUND__
        API-->>B: 404 (X-Cache: HIT)
    else miss, or Redis down
        R-->>API: nil / error
        API->>PG: SELECT link WHERE shortCode
        alt found
            PG-->>API: link
            API->>R: SET link:abc123 (TTL ~1h ±10%)
            API->>Buf: recordClick
            API-->>B: 302 (X-Cache: MISS)
        else not found
            API->>R: SET link:abc123 __NOT_FOUND__ (30 s)
            API-->>B: 404
        end
    end
```

### 3.2 Create a link (`POST /api/links`)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant MW as Rate limit + optionalAuth
    participant C as Link controller
    participant S as Link service
    participant PG as Postgres
    participant R as Redis

    B->>MW: POST /api/links {longUrl, customAlias?}
    MW->>MW: under 10/min? valid token if sent?
    MW->>C: userId (or anonymous)
    C->>C: zod: URL length, alias pattern, reserved words
    C->>S: createShortLink
    S->>S: http(s) only, not our own domain
    alt custom alias
        S->>PG: INSERT shortCode = alias
        PG-->>S: unique violation → 409 "alias taken"
    else generated code
        loop up to 5 attempts
            S->>S: generateShortCode (crypto.randomInt)
            S->>PG: INSERT
            Note over S,PG: unique violation → retry with a new code
        end
    end
    S->>R: DEL link:code (clear any cached "not found")
    S-->>B: 201 {shortCode, shortUrl, ...}
```

### 3.3 Click analytics pipeline

```mermaid
flowchart LR
    RD["Redirect handler"] -->|"recordClick()<br/>sync, no I/O"| BUF["In-memory buffer<br/>cap 10,000, drops oldest"]
    TM(["Timer<br/>every 2 s"]) -->|flush| BUF
    BUF -->|"500 events reached"| FL
    TM --> FL["flushClicks()<br/>one batch at a time"]
    FL -->|"createMany (1 INSERT)"| PG[("ClickEvent table")]
    FL -.->|"FK error: link deleted"| FIX["keep clicks of existing links,<br/>retry once"]
    FL -.->|"DB down"| BACK["put batch back<br/>(bounded)"]
    SD(["SIGTERM"]) -->|"flush before DB closes"| FL

    ST["GET /api/links/:id/stats"] -->|"COUNT, GROUP BY day,<br/>GROUP BY referrer"| PG
```

Trade-off: a hard crash loses at most one flush interval (about 2 s) of clicks. A durable queue would remove that risk.

### 3.4 Authentication

```mermaid
sequenceDiagram
    participant B as Browser
    participant API as Auth controller + service
    participant PG as Postgres

    B->>API: POST /api/auth/signup {email, password}
    API->>API: zod: valid email, 8-128 char password
    API->>API: scrypt(password, random salt)
    API->>PG: INSERT user (email unique)
    API-->>B: {user, token (JWT, 7 d)}
    Note over B: token kept in localStorage
    B->>API: GET /api/links  (Authorization: Bearer token)
    API->>API: verify HS256 signature + expiry
    API->>PG: SELECT links WHERE userId = token.sub
```

---

## 4. Data model

```mermaid
erDiagram
    User ||--o{ Link : owns
    Link ||--o{ ClickEvent : receives

    User {
        int id PK
        string email UK
        string passwordHash
        datetime createdAt
    }
    Link {
        int id PK
        string shortCode UK
        string longUrl
        int userId FK "nullable (anonymous links)"
        datetime createdAt
    }
    ClickEvent {
        bigint id PK
        int linkId FK "cascade delete"
        datetime createdAt
        string referrer "host only, nullable"
        string userAgent "truncated"
    }
```

| Index | Serves |
|---|---|
| `Link.shortCode` (unique) | the redirect lookup, and collision detection on create |
| `Link(userId, id)` | "my links" list with keyset pagination |
| `ClickEvent(linkId, createdAt)` | every stats query (per-link, time-bounded) |
| `User.email` (unique) | login, duplicate-signup detection |

Deleting a user sets `Link.userId` to null. Deleting a link cascades to its click events.

---

## 5. Frontend

```mermaid
flowchart TD
    L["layout.tsx<br/>AuthProvider + Header"] --> HOME["/ (page.tsx)<br/>ShortenForm"]
    L --> LOGIN["/login"] --> AF[AuthForm]
    L --> SIGNUP["/signup"] --> AF
    L --> DASH["/dashboard<br/>list, copy, delete"]
    L --> STATS["/dashboard/[id]<br/>BarChart + referrers"]

    DASH --> SF[ShortenForm]
    DASH --> CB[CopyButton]
    HOME --> SF
    SF --> API
    AF --> AUTH
    DASH --> RA[useRequireAuth] --> AUTH
    STATS --> RA

    AUTH["lib/auth.tsx<br/>user state, login, logout"] --> API
    API["lib/api.ts<br/>typed fetch client, token storage"] -->|"HTTP + Bearer"| BE([Backend API])
```

The frontend contains no business logic. It renders state and calls the API. Pages that need a user use `useRequireAuth`, which redirects to `/login` when no valid session exists.

---

## 6. Deployment

```mermaid
flowchart LR
    GH[("GitHub<br/>main branch")]
    GH -->|"push triggers"| CI["GitHub Actions<br/>typecheck, build, 99 tests<br/>(Postgres + Redis services)<br/>frontend build, Docker build"]
    GH -->|"auto-deploy"| VC[Vercel<br/>frontend/]
    GH -->|"auto-deploy"| RN["Render<br/>backend/Dockerfile"]

    RN --> ST["docker-start.sh<br/>1. prisma migrate deploy (direct URL)<br/>2. node dist/server.js"]
    ST --> NEON[("Neon Postgres<br/>app: pooled URL (PgBouncer)<br/>migrations: direct URL")]
    ST --> RD[("Render Redis")]
```

Locally, `docker-compose.yml` runs the same stack: Postgres, Redis, a one-shot `migrate` service, the API, and the web app.

---

## 7. Where is X implemented?

Paths are relative to the repo root.

### 7.1 Core features

| Feature | Files |
|---|---|
| App assembly (middleware order, routes) | [backend/src/app.ts](../backend/src/app.ts) |
| Process start, graceful shutdown | [backend/src/server.ts](../backend/src/server.ts) |
| Create a short link | [link.routes.ts](../backend/src/routes/link.routes.ts) → [link.controller.ts](../backend/src/controllers/link.controller.ts) (`postLink`) → [link.service.ts](../backend/src/services/link.service.ts) (`createShortLink`) |
| Random code generation | [shortCode.ts](../backend/src/lib/shortCode.ts) |
| Custom aliases and reserved words | [validation.ts](../backend/src/lib/validation.ts) (`createLinkSchema`, `RESERVED_ALIASES`) |
| Redirect | [redirect.controller.ts](../backend/src/controllers/redirect.controller.ts) |
| List my links (keyset pagination) | [link.service.ts](../backend/src/services/link.service.ts) (`listUserLinks`) |
| Delete a link (ownership check, cache invalidation) | [link.service.ts](../backend/src/services/link.service.ts) (`deleteUserLink`) |
| Per-link stats (totals, daily series, referrers) | [stats.service.ts](../backend/src/services/stats.service.ts), [link.controller.ts](../backend/src/controllers/link.controller.ts) (`getStats`) |

### 7.2 Caching

| Concern | Files |
|---|---|
| Redis connection (fail-fast, optional) | [redis.ts](../backend/src/lib/redis.ts) |
| Cache operations: get / set / negative cache / invalidate / health | [linkCache.ts](../backend/src/lib/linkCache.ts) |
| Cache-aside logic and `X-Cache` header | [redirect.controller.ts](../backend/src/controllers/redirect.controller.ts) |
| Invalidation on create and delete | [link.service.ts](../backend/src/services/link.service.ts) |
| TTL settings | [env.ts](../backend/src/config/env.ts) (`cacheTtlSeconds`, `cacheNotFoundTtlSeconds`) |
| Redis container config (LRU, 128 MB, no persistence) | [docker-compose.yml](../docker-compose.yml) |
| Tests | [cache.test.ts](../backend/tests/integration/cache.test.ts) |

### 7.3 Click analytics

| Concern | Files |
|---|---|
| In-memory buffer, batching, retry, backpressure | [clickRecorder.ts](../backend/src/lib/clickRecorder.ts) |
| Recording a click on redirect | [redirect.controller.ts](../backend/src/controllers/redirect.controller.ts) (`track`) |
| Starting the timer; flush on shutdown | [server.ts](../backend/src/server.ts) |
| Table and index | [schema.prisma](../backend/prisma/schema.prisma) (`ClickEvent`), [add_click_events migration](../backend/prisma/migrations/20261208120305_add_click_events/migration.sql) |
| Stats queries | [stats.service.ts](../backend/src/services/stats.service.ts) |
| Chart UI | [BarChart.tsx](../frontend/src/components/BarChart.tsx), [dashboard/[id]/page.tsx](../frontend/src/app/dashboard/[id]/page.tsx) |
| Tests | [analytics.test.ts](../backend/tests/integration/analytics.test.ts) |

### 7.4 Authentication and authorization

| Concern | Files |
|---|---|
| Signup / login / me endpoints | [auth.routes.ts](../backend/src/routes/auth.routes.ts), [auth.controller.ts](../backend/src/controllers/auth.controller.ts), [auth.service.ts](../backend/src/services/auth.service.ts) |
| Password hashing (scrypt) | [password.ts](../backend/src/lib/password.ts) |
| JWT sign / verify (algorithm pinned) | [jwt.ts](../backend/src/lib/jwt.ts) |
| `requireAuth` / `optionalAuth` middleware | [auth.ts](../backend/src/middleware/auth.ts) |
| Ownership enforced in queries | [link.service.ts](../backend/src/services/link.service.ts), [stats.service.ts](../backend/src/services/stats.service.ts) |
| Frontend session state | [auth.tsx](../frontend/src/lib/auth.tsx), [api.ts](../frontend/src/lib/api.ts) (token storage), [useRequireAuth.ts](../frontend/src/lib/useRequireAuth.ts) |
| Tests | [auth.test.ts](../backend/tests/integration/auth.test.ts), [password.test.ts](../backend/tests/unit/password.test.ts), [jwt.test.ts](../backend/tests/unit/jwt.test.ts) |

### 7.5 Security and abuse prevention

| Concern | Files |
|---|---|
| Rate limiting (create / redirect / auth) | [rateLimit.ts](../backend/src/middleware/rateLimit.ts), applied in the `*.routes.ts` files and [app.ts](../backend/src/app.ts) |
| Security headers, CORS, body size limit, proxy trust | [app.ts](../backend/src/app.ts), [env.ts](../backend/src/config/env.ts) |
| Input validation (zod) | [validation.ts](../backend/src/lib/validation.ts) |
| Self-link blocking, http/https only | [link.service.ts](../backend/src/services/link.service.ts) |
| Error handling (no stack traces to clients; body-parser errors → 4xx) | [errorHandler.ts](../backend/src/middleware/errorHandler.ts), [AppError.ts](../backend/src/middleware/AppError.ts) |
| Impossible codes rejected before cache or DB | [redirect.controller.ts](../backend/src/controllers/redirect.controller.ts) |

### 7.6 Data layer

| Concern | Files |
|---|---|
| Schema (models, indexes, relations) | [schema.prisma](../backend/prisma/schema.prisma) |
| Migrations | [backend/prisma/migrations/](../backend/prisma/migrations/) |
| Prisma client singleton | [prisma.ts](../backend/src/lib/prisma.ts) |
| Prisma CLI config | [prisma.config.ts](../backend/prisma.config.ts) |

### 7.7 Configuration and health

| Concern | Files |
|---|---|
| Env vars, fail-fast on missing secrets | [env.ts](../backend/src/config/env.ts), [.env.example](../backend/.env.example) |
| Liveness (`/health/live`) and readiness (`/health`) | [health.routes.ts](../backend/src/routes/health.routes.ts), [health.controller.ts](../backend/src/controllers/health.controller.ts) |

### 7.8 Frontend

| Concern | Files |
|---|---|
| Layout, global providers | [layout.tsx](../frontend/src/app/layout.tsx), [Header.tsx](../frontend/src/components/Header.tsx) |
| Landing page + shorten form | [page.tsx](../frontend/src/app/page.tsx), [ShortenForm.tsx](../frontend/src/components/ShortenForm.tsx) |
| Login / signup | [login/page.tsx](../frontend/src/app/login/page.tsx), [signup/page.tsx](../frontend/src/app/signup/page.tsx), [AuthForm.tsx](../frontend/src/components/AuthForm.tsx) |
| Dashboard | [dashboard/page.tsx](../frontend/src/app/dashboard/page.tsx), [CopyButton.tsx](../frontend/src/components/CopyButton.tsx) |
| API client and types | [api.ts](../frontend/src/lib/api.ts) |
| Build config | [next.config.ts](../frontend/next.config.ts), [tailwind.config.ts](../frontend/tailwind.config.ts) |

### 7.9 Testing

| Concern | Files |
|---|---|
| Test config (test DB, env overrides) | [vitest.config.mts](../backend/vitest.config.mts) |
| Test DB creation + migration, safety guard | [globalSetup.ts](../backend/tests/globalSetup.ts) |
| Unit tests | [tests/unit/](../backend/tests/unit/) |
| Integration tests (API, auth, cache, analytics, rate limit) | [tests/integration/](../backend/tests/integration/) |

### 7.10 Build, CI/CD and deployment

| Concern | Files |
|---|---|
| CI pipeline | [.github/workflows/ci.yml](../.github/workflows/ci.yml) |
| API image (multi-stage, non-root, healthcheck) | [backend/Dockerfile](../backend/Dockerfile) |
| Startup: migrate then serve | [backend/docker-start.sh](../backend/docker-start.sh) |
| Web image (Next.js standalone) | [frontend/Dockerfile](../frontend/Dockerfile) |
| Local full stack | [docker-compose.yml](../docker-compose.yml) |
| Render infrastructure | [render.yaml](../render.yaml) |
| Deploy guide | [DEPLOY.md](DEPLOY.md) |
| Load test + results | [backend/scripts/benchmark.sh](../backend/scripts/benchmark.sh), [benchmark.mjs](../backend/scripts/benchmark.mjs), [BENCHMARK.md](BENCHMARK.md) |

---

## 8. Repository map

```
.
├── backend/
│   ├── src/
│   │   ├── server.ts            process start + graceful shutdown
│   │   ├── app.ts               middleware + route wiring
│   │   ├── config/env.ts        typed environment config
│   │   ├── routes/              URL → controller mapping
│   │   ├── controllers/         HTTP handling, input parsing
│   │   ├── services/            business logic (links, auth, stats)
│   │   ├── middleware/          auth, rate limits, error handling
│   │   └── lib/                 cache, redis, click buffer, hashing, jwt, codes, validation
│   ├── prisma/                  schema + migrations
│   ├── tests/                   unit + integration
│   ├── scripts/                 benchmark
│   ├── Dockerfile, docker-start.sh
│   └── vitest.config.mts
├── frontend/
│   └── src/
│       ├── app/                 pages (App Router)
│       ├── components/          UI pieces
│       └── lib/                 API client, auth state
├── docs/                        ARCHITECTURE, BENCHMARK, DEPLOY
├── .github/workflows/ci.yml
├── docker-compose.yml
├── render.yaml
└── README.md, PLAN.md
```
