# Configuration

All configuration is done with environment variables loaded from the `.env`
file at the repository root (dotenv). The backend loads it by an absolute path
derived from its own module location, so the working directory does not matter;
`node-pg-migrate` commands pass `--envPath ../.env` for the same reason. Copy
`.env.sample` to `.env` once at the repo root. Variables already present in the
process environment take precedence over the `.env` file (dotenv does not
override them).

## Core

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | `development`, `production` or `test` |
| `PORT` | `3000` | Backend listen port |
| `HOST` | `0.0.0.0` | Backend bind address |
| `LOG_ENABLED` | `true` | Set to `false` to silence all logging |
| `LOG_LEVEL` | `info` | pino level: `fatal`, `error`, `warn`, `info`, `debug`, `trace` |
| `DATABASE_URL` | `postgres://watodo:dbPass123@localhost:5432/watodo` | PostgreSQL connection string |
| `AUTO_MIGRATE` | `true` | Apply pending database migrations automatically at backend startup; set to `false` to run them manually instead |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection string |
| `BASE_URL` | `http://localhost:3000` | Public URL of the backend; used to build OAuth redirect URLs |
| `APP_URL` | `http://localhost:5173` | Public URL of the web app; used for links inside notification emails and as the default allowed CORS origin |
| `CORS_ORIGIN` | value of `APP_URL` | Comma-separated list of origins allowed to make credentialed cross-origin API requests (CORS). Set only when the frontend is hosted on a different origin than the API; never a wildcard |
| `SECURITY_CONTACT` | `mailto:security@example.com` | Security contact published in `/.well-known/security.txt` (RFC 9116). In the Docker image the file is generated at container start, so set your own contact here without rebuilding |
| `BODY_LIMIT_BYTES` | `1048576` (1 MB) | Maximum request body size; larger requests are rejected with 413 |
| `REQUEST_TIMEOUT_MS` | `30000` (30 s) | Requests taking longer than this are terminated |
| `TRUSTED_PROXY_IPS` | unset | Comma-separated IPs/CIDRs of reverse proxies trusted for `X-Forwarded-For` (used for rate-limit keys). When unset, no proxy is trusted, so the header cannot be spoofed to bypass rate limits. Set this when running behind a reverse proxy |

## Rate limiting

The API applies a rate limit of 300 requests per minute per key. Authenticated
requests are keyed by access token (so one user cannot exhaust the shared
per-IP budget behind a proxy); unauthenticated requests are keyed by IP. The
demo entry endpoint (`POST /api/v1/demo/enter`) has a stricter limit of 10
requests per minute. Configure trusted proxies via `TRUSTED_PROXY_IPS` (see
above) so rate-limit keys use the real client IP behind a reverse proxy.

## Scheduled jobs

| Variable | Default | Description |
|----------|---------|-------------|
| `CRITICAL_SLOT_ALERT_DAYS` | `7` | Notify series managers about occurrences within this many days that still have unfilled critical slots |
| `CRITICAL_SLOT_ALERT_INTERVAL_MINUTES` | `60` | How often that check runs |

## OAuth login providers (optional)

Set BOTH the id and the secret to enable a provider; the login page only shows
providers that are configured.

| Provider | Variables | Where to create the app |
|----------|-----------|-------------------------|
| Discord | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | https://discord.com/developers/applications |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | https://console.cloud.google.com/apis/credentials (OAuth client) |
| Microsoft | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | https://entra.microsoft.com (App registrations) |

See [OAuth login providers](/self-hosting/oauth-providers) for the redirect URIs.

## Email notifications (optional)

Email delivery stays disabled while `MAIL_PROVIDER` is unset.

| Variable | Description |
|----------|-------------|
| `MAIL_PROVIDER` | `resend`, `mailgun`, `usesend` or `smtp` |
| `MAIL_FROM` | Sender address; must be verified at the provider, e.g. `"Watodo <notifications@example.com>"` |
| `RESEND_API_KEY` | Resend (https://resend.com) API key from the dashboard |
| `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_REGION` | Mailgun API key and sending domain; region `us` (default) or `eu` |
| `USESEND_API_KEY`, `USESEND_BASE_URL` | useSend; point `USESEND_BASE_URL` at a self-hosted instance (default `https://api.usesend.com`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Plain SMTP via nodemailer |

## Web push notifications (optional)

Push delivery stays disabled while the VAPID keys are unset. Generate a key pair
once (run from `backend/`):

```bash
npx web-push generate-vapid-keys
```

Then set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a contact for
the push service, usually a `mailto:` address).

## Multi-organization mode (optional)

The app supports multiple organizations per instance, but most deployments serve
a single one. The default is single-org mode: the organization selector and all
organization name badges (on events, notifications, etc.) are hidden in the UI.

| Variable | Default | Description |
|----------|---------|-------------|
| `MULTI_ORG` | `false` | Set to `true` to enable multi-organization mode and show the organization selector and organization name badges |
| `AUTO_APPROVE_USERS` | `false` | Set to `true` to automatically add first-time logins to the single organization. Only applies when exactly one organization exists. Keep off to require admin approval of new users, so non-public events stay hidden from unapproved accounts |

## Object storage (optional)

Attachments (on organizations, teams, events, event occurrences, users and work
roles) and profile pictures are stored in S3-compatible object storage (AWS S3,
RustFS, Garage, MinIO, ...). When the variables below are unset, the attachment
features are hidden from the UI. In demo mode they stay visible but read-only.
Profile pictures are additionally scaled server-side: a square, center-cropped
256x256 WebP thumbnail is generated at upload and served to clients, so large
uploads do not translate into large downloads in the UI (the original is kept
in the bucket).

| Variable | Default | Description |
|----------|---------|-------------|
| `S3_ENDPOINT` | unset | Base URL of the S3 service, e.g. `https://s3.example.com` or `http://localhost:9000` |
| `S3_REGION` | `us-east-1` | Bucket region. Must match the region the S3 service signs with: the SigV4 credential scope includes the region, so a mismatch is rejected with `AuthorizationHeaderMalformed`. Garage's default region is `garage` (set `s3_region` in its config to change it) |
| `S3_BUCKET` | unset | Bucket name |
| `S3_ACCESS_KEY_ID` | unset | Access key id |
| `S3_SECRET_ACCESS_KEY` | unset | Secret access key |
| `S3_FORCE_PATH_STYLE` | `false` | Set to `true` for path-style addressing (`endpoint/bucket/key`), required by RustFS/Garage/MinIO |
| `S3_MAX_UPLOAD_BYTES` | `10485760` | Max size of a single uploaded attachment (10 MiB) |

## Demo mode (optional)

Set `DEMO_MODE=true` to run the instance as a public demo: it uses an in-process
PGlite database (no PostgreSQL or Redis needed), seeds it with test data on
startup, and resets it periodically. See [Demo mode](/self-hosting/demo-mode).
When demo mode is active, `DATABASE_URL`, `REDIS_URL`, the OAuth provider
variables and the notification delivery variables are ignored, and no email or
push notifications are ever sent.

| Variable | Default | Description |
|----------|---------|-------------|
| `DEMO_MODE` | `false` | Set to `true` to run as a demo instance (mutually exclusive with normal mode) |
| `DEMO_RESET_INTERVAL_MINUTES` | `30` | How often the demo database is reset, discarding all visitor changes |
| `DEMO_SNAPSHOT_MAX_AGE_HOURS` | `24` | When the seed snapshot is older than this, the database is re-seeded from scratch with current dates on the next reset (the seed data is time-relative) |
