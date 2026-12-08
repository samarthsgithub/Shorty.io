# Deploying the MVP (Neon + Render + Vercel + UptimeRobot)

| Piece | Where | Cost |
|---|---|---|
| Postgres | [Neon](https://neon.tech) | free, does not expire |
| API + Redis cache | Render (defined in [`render.yaml`](../render.yaml)) | free |
| Web app | Vercel | free |
| Keep-alive ping | UptimeRobot | free |

## 1. Postgres on Neon
Create a project, then copy **two** connection strings from the dashboard's *Connect* dialog (toggle *Connection pooling* on and off):

| Env var | Which one | Edit the string so it ends with |
|---|---|---|
| `DATABASE_URL` | **Pooled** (host contains `-pooler`) | `?sslmode=require&pgbouncer=true&connect_timeout=15` |
| `DIRECT_URL` | **Direct** (same host without `-pooler`) | `?sslmode=require&connect_timeout=15` |

Notes:
- Remove `&channel_binding=require` if Neon includes it. Prisma's engine doesn't need it.
- The app uses the pooled URL at runtime (many short connections are what a serverless pooler is for). Migrations use the direct URL, because PgBouncer doesn't support the session locks `prisma migrate` takes.
- **Never commit these.** They contain the password. They go only into Render's dashboard.

## 2. API and Redis on Render
1. **New → Blueprint**, connect this repo, apply. Render creates `shorty-redis` and `shorty-api`, wires `REDIS_URL`, generates `JWT_SECRET`, and sets `TRUST_PROXY=1`.
2. It will ask for the variables marked `sync: false`. Fill in `DATABASE_URL` and `DIRECT_URL` from step 1. You can leave `BASE_URL` and `CORS_ORIGIN` for later.
3. Wait for **Live** (the first boot applies the migrations). Open `<API URL>/health`. Expect `{"status":"ok","db":"up","cache":"up"}`.
4. Set `BASE_URL` to the API URL (e.g. `https://shorty-api-xxxx.onrender.com`). Set `CORS_ORIGIN` after step 3. Saving redeploys.

## 3. Web app on Vercel
1. **Add New → Project**, import the repo, **Root Directory = `frontend`**.
2. Environment variable: `NEXT_PUBLIC_API_URL` = the Render API URL (no trailing slash). It is inlined at build time, so changing it needs a redeploy.
3. Deploy, then put the Vercel URL into Render's `CORS_ORIGIN`.

## 4. Keep the API awake with UptimeRobot
Render's free web service sleeps after 15 minutes without traffic (first request then takes ~50 s).
1. Sign up at [uptimerobot.com](https://uptimerobot.com) (free plan: 50 monitors, 5-minute interval).
2. **+ New monitor** → type **HTTP(s)**.
3. URL: `https://<your-api>.onrender.com/health/live`, interval **5 minutes**.
4. Create. Optionally add your email as the alert contact, so you hear when it is down.

Why `/health/live` and not `/health`: `/health` runs a database query. Pinging it every 5 minutes would keep Neon's compute awake 24/7 and burn through its free monthly compute hours. `/health/live` only proves the process is up, so Neon can still suspend when the site is idle (the first real request after a quiet spell then takes about a second longer).
Render's free tier provides 750 instance-hours a month, enough for one service to stay up all month.

## 5. Check it works
```bash
API=https://<your-api>.onrender.com
curl $API/health/live
curl $API/health
curl -s -XPOST $API/api/links -H 'content-type: application/json' -d '{"longUrl":"https://example.com"}'
curl -sI $API/<shortCode>        # 302, X-Cache: MISS, then HIT on the second call
```
Then open the Vercel URL, sign up, create a link, click it, and open its stats.

## Things to know
- **Short links use the API's domain** (`https://<api>.onrender.com/abc123`). A custom short domain later means pointing it at the API and changing `BASE_URL`.
- **Rate limiting behind a proxy:** `TRUST_PROXY=1` takes the client IP from `X-Forwarded-For`. If everyone seems to share one IP (limits trigger too fast), raise `TRUST_PROXY`.
- **Secrets** live only in Render/Vercel/Neon dashboards. Rotating `JWT_SECRET` logs everyone out.
- **Migrations on boot** suit a single instance. With replicas, run them as a separate job (like the `migrate` service in `docker-compose.yml`).
- **Redis free tier** is small (25 MB) and not persisted. That is fine for a cache: it refills from Postgres.
