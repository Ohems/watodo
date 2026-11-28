# Demo mode

Demo mode lets you run a public, throwaway instance of Watodo that anyone can
explore without signing up. Visitors click **Enter demo mode** on the login
page and are instantly logged in as a pre-seeded admin user with full access to
sample organizations, events, teams, sites and more.

The instance runs entirely on an in-process
[PGlite](https://pglite.dev/) database (WebAssembly Postgres), so **no
PostgreSQL or Redis container is needed**. All changes are discarded
periodically, and no email or push notifications are ever sent.

## How it works

- On startup the backend creates a fresh PGlite database, applies migrations,
  seeds the permissions and a full test dataset (the same data as
  `npm run seed:data -w backend`), and takes a snapshot of that state.
- Every `DEMO_RESET_INTERVAL_MINUTES` the database is reset from the snapshot,
  so all edits made by visitors disappear.
- If the snapshot is older than `DEMO_SNAPSHOT_MAX_AGE_HOURS`, the database is
  re-seeded from scratch on the next reset instead, because the seed data is
  time-relative (events across the previous/current/next month) and would
  otherwise show stale dates on a long-running demo.
- The login page shows only the **Enter demo mode** button (no OAuth provider
  buttons). Clicking it calls `POST /api/v1/demo/enter`, which issues a session
  token for the demo admin user.

Demo mode and normal mode are mutually exclusive: one instance is either a demo
or a normal instance, controlled solely by `DEMO_MODE`.

## Running a demo with Docker

The published image `ohems/watodo` includes PGlite, so demo mode works out of
the box:

```bash
docker run -d --name watodo-demo \
  --restart unless-stopped \
  -p 8080:8080 \
  -e DEMO_MODE=true \
  -e DEMO_RESET_INTERVAL_MINUTES=30 \
  -e BASE_URL=https://demo.example.com \
  -e APP_URL=https://demo.example.com \
  ohems/watodo:latest
```

Only `DEMO_MODE=true` is required. `BASE_URL`/`APP_URL` should point at the
public URL of the demo (used in links). No `DATABASE_URL`, `REDIS_URL` or OAuth
credentials are needed.

Or with docker compose:

```yaml
services:
  watodo-demo:
    image: ohems/watodo:latest
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      DEMO_MODE: "true"
      DEMO_RESET_INTERVAL_MINUTES: "30"
      DEMO_SNAPSHOT_MAX_AGE_HOURS: "24"
      BASE_URL: ${BASE_URL:-http://localhost:8080}
      APP_URL: ${APP_URL:-http://localhost:8080}
    # Resource limits are strongly recommended for a public demo: the demo
    # runs an in-process database, so without a cap a malicious visitor could
    # exhaust memory and affect the host or other containers.
    deploy:
      resources:
        limits:
          memory: 512M
          cpus: "1.0"
```

The equivalent `docker run` flags are `--memory=512m --cpus=1.0`.

## Running a demo from source

```bash
cd backend
DEMO_MODE=true npm run dev
```

The backend listens on `PORT` (default 3000); run the frontend dev server
separately (`npm run dev:frontend` from the repo root) and open
http://localhost:5173.

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DEMO_MODE` | `false` | Set to `true` to run as a demo instance |
| `DEMO_RESET_INTERVAL_MINUTES` | `30` | Reset interval; all visitor changes are discarded on each reset |
| `DEMO_SNAPSHOT_MAX_AGE_HOURS` | `24` | Re-seed with fresh dates when the snapshot is older than this |

See [Configuration](/self-hosting/configuration) for the full variable
reference.

## Security notes

- A demo instance gives every visitor admin access to the seeded data. Do not
  point `DEMO_MODE=true` at an instance that also serves real data (the modes
  are mutually exclusive, so this cannot happen by accident).
- Always set container resource limits (see the compose example above) when
  exposing a demo publicly. The demo database runs in-process, so without a
  memory/CPU cap a malicious visitor could affect the host or other containers.
- Put the demo behind a reverse proxy with TLS for public hosting, same as a
  normal instance; see [Production deployment](/self-hosting/production).
- Consider a rate limit at the proxy level: the built-in rate limit (1000
  requests/minute per IP) applies, but a public demo may want stricter limits.
