# URL Shortener — Project Plan

A resume project, built to look and behave like a real production system, not a tutorial toy.
This file is the map. We build one module at a time, and every module gets a "why" section
before code — that's where the system design learning happens.

## 1. What "production quality" means here

A shortener sounds trivial (`long url -> short code -> redirect`), which is exactly why it's a
good resume project: the interesting part isn't the happy path, it's everything around it.
We'll deliberately build in the things that separate a toy from a real system:

- **Correctness under concurrency** — two people shortening at the same second shouldn't collide.
- **Fast redirects** — the redirect endpoint is the hottest path in the whole system (read-heavy,
  latency-sensitive), so it gets special treatment (caching, indexing).
- **Abuse resistance** — rate limiting, input validation, open-redirect protection.
- **Observability** — structured logs, click analytics, health checks.
- **Clean boundaries** — layered backend (routes -> controllers -> services -> data access) so it
  reads like code a team maintains, not a single `index.js`.

## 2. Tech stack (already chosen)

| Layer | Choice | Why |
|---|---|---|
| Frontend | Next.js + TypeScript + Tailwind | App Router gives SSR/SEO for the landing + redirect pages, TS for safety, Tailwind for fast/consistent styling — all common in real job stacks |
| Backend | Node.js + Express + TypeScript | Simple, explicit, widely understood — good for explaining design decisions in an interview |
| DB | PostgreSQL | Relational integrity for users/links, strong indexing, easy to reason about |
| ORM | Prisma | Type-safe queries, migrations as code, good DX |
| Cache (later) | Redis | Standard pairing for a read-heavy redirect path |

You already have Postgres running via `docker-compose.yml`, and a starter Prisma schema with
`User` and `Link` models — that's module 1 and part of module 2, already in progress.

## 3. High-level architecture

```mermaid
flowchart LR
    subgraph Client
        Browser
    end

    Browser -- "1. POST /api/links (create short URL)" --> API
    Browser -- "2. GET /:shortCode (visit short link)" --> API

    subgraph Backend [Express API]
        API[Routes] --> SVC[Services]
        SVC --> DAL[Prisma Client]
    end

    subgraph Data
        PG[(PostgreSQL)]
        RD[(Redis - added later)]
    end

    DAL --> PG
    SVC -. "cache hot redirects" .-> RD

    Frontend[Next.js Frontend] -- "calls" --> API
```

Two very different traffic patterns share this system, and that distinction drives a lot of
later decisions:

- **Write path** (create a short link): low volume, can afford a DB round trip and validation.
- **Read path** (redirect): high volume, must be fast, is the thing a recruiter/interviewer will
  poke at first (`curl -I https://yoursite/abc123`).

## 4. Data model (starting point, will evolve)

Current schema is a good MVP. We'll extend it as we hit real requirements instead of
over-designing upfront:

```
User
 - id, email, passwordHash, createdAt

Link
 - id, shortCode (unique), longUrl, createdAt, userId (nullable — anonymous links allowed)
```

Planned additions, introduced when the module that needs them arrives (not now):
- `expiresAt` — optional link expiry (module: core shortening logic)
- `clicks` counter or a separate `ClickEvent` table — analytics (module: analytics)
- `isCustomAlias` — distinguishes user-picked slugs from generated ones (module: core logic)

## 5. API design (draft, refined per module)

```
POST   /api/links            create a short link            (public + authenticated)
GET    /:shortCode           redirect to the long URL        (public, hot path)
GET    /api/links            list current user's links       (authenticated)
GET    /api/links/:id/stats  click analytics for a link       (authenticated)
DELETE /api/links/:id        delete a link                    (authenticated)
POST   /api/auth/signup
POST   /api/auth/login
```

## 6. Build order (modules)

We go roughly in this order — each one is small enough to finish and understand fully before
moving on. I'll flag the system design concept each module teaches.

1. **Project setup & foundations** *(in progress)*
   Express + TS server skeleton, layered folder structure, env config, health check endpoint,
   centralized error handling. *Concept: separation of concerns / layered architecture.*

2. **Database schema & migrations**
   Finalize `User`/`Link` schema, run Prisma migrations, seed script. *Concept: relational
   modeling, indexing strategy (why `shortCode` needs a unique index).*

3. **Core shortening logic**
   The `POST /api/links` endpoint: generate a short code from a long URL. *Concept: base62
   encoding vs. random generation vs. collision handling — the actual "interesting" algorithm
   in a URL shortener, and the classic system design interview question.*

4. **Redirect endpoint**
   The `GET /:shortCode` hot path. *Concept: read-heavy optimization, DB indexing, why this
   endpoint gets cached later.*

5. **Validation & abuse prevention**
   Input validation (valid URL, no shortening our own domain, block malicious URLs), rate
   limiting. *Concept: open redirect vulnerabilities, rate limiting algorithms (token bucket
   etc.), defense in depth.*

6. **Authentication**
   Signup/login with JWT, password hashing, protecting "my links" routes. *Concept: stateless
   auth, password storage (bcrypt), authz vs authn.*

7. **Caching layer (Redis)**
   Cache short-code -> long-URL lookups for the redirect hot path. *Concept: cache-aside
   pattern, cache invalidation, when caching actually matters (measuring, not guessing).*

8. **Click analytics**
   Track clicks asynchronously so it never slows down a redirect. *Concept: async/queued
   writes, fire-and-forget vs. guaranteed delivery trade-offs.*

9. **Frontend (Next.js)**
   Landing page + shorten form, auth pages, dashboard with link list & stats. Built once the
   API is stable so it's not chasing a moving target.

10. **Testing**
    Unit tests for services (shortening logic, validation), integration tests for API routes.

11. **Deployment & ops**
    Dockerize backend/frontend, environment configs per stage, structured logging, basic
    monitoring/health checks, CI (lint + test on push). *Concept: 12-factor config, what
    "production ready" actually checks for.*

## 7. Explicitly out of scope (for now)

Things a resume project doesn't need and would just add noise: multi-region deployment,
Kafka/event streaming, custom domains, GraphQL, microservices split. If time allows after the
above, these can become a "future work" section in the README — interviewers like seeing that
you know the next step even if you didn't build it.

## 8. How we'll work

For each module: I explain the design decision and trade-offs first, we agree on the approach,
then I implement just that module, then we test it before moving on. No module starts until the
previous one runs correctly.
