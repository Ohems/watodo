# Running with Docker

Watodo is published as a ready-to-run Docker image on Docker Hub:

```
ohems/watodo
```

A new image is built and pushed automatically whenever a GitHub release is
published (see `.github/workflows/publish-docker.yml` in the repository). Tags are
`latest` plus the release version, e.g. `1.2.3`, `1.2` and `1`.

The image contains both the API server and the built web app. A small web server
inside the container listens on `WEB_PORT` (default **8080**) and proxies `/api`
and `/docs` to the API (on `PORT`, default 3000), so the whole app is served from a
single port. `NODE_ENV=production` is already set in the image; everything else is
configured with the environment variables from [Configuration](/self-hosting/configuration).

## Prerequisites

- Docker (with the Compose plugin if you want the compose setup below)

## Run directly with docker

Create an env file and set at least
`DATABASE_URL`, `REDIS_URL`, `BASE_URL`, `APP_URL` and one OAuth provider
(see [OAuth login providers](/self-hosting/oauth-providers)). `BASE_URL` must be
the public URL of the app (used for OAuth redirects), e.g. `http://localhost:8080`
for a local test.

```bash
docker pull ohems/watodo:latest

# If the databases run on the same host, the container reaches them via
# host.docker.internal (on Linux add --add-host=host.docker.internal:host-gateway):
docker run -d --name watodo \
  --restart unless-stopped \
  -p 8080:8080 \
  --env-file .env \
  ohems/watodo:latest
```

Pending database migrations are applied automatically when the app starts
(`AUTO_MIGRATE=true`, the default; set it to `false` and run
`docker run --rm --env-file .env -e DATABASE_URL=... ohems/watodo:latest npm run migrate -w backend`
once per upgrade instead).

Then open http://localhost:8080. The API health check is at
http://localhost:8080/api/health and the interactive API docs (Swagger UI) at
http://localhost:8080/docs.

Container-specific variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `WEB_PORT` | `8080` | Port the web server (frontend + `/api` proxy) listens on; map this one |
| `PORT` | `3000` | Port the API server listens on inside the container |
| `API_URL` | `http://127.0.0.1:3000` | Where the web server forwards `/api` and `/docs` requests |

## Run with docker compose

This template has everything the app needs to run:
the app itself, PostgreSQL and Redis. An optional Garage service (S3-compatible
object storage for attachments and profile pictures) is included below but
commented out.

```yaml
services:
  watodo:
    image: ohems/watodo:latest
    restart: unless-stopped
    ports:
      - "8080:8080"
    # Resource limits keep one instance from starving the host or other
    # containers. Adjust to your server's capacity.
    deploy:
      resources:
        limits:
          memory: 1G
          cpus: "2.0"
    environment:
      # Point the app at the databases defined in this file:
      DATABASE_URL: postgres://watodo:${POSTGRES_PASSWORD:-dbPass123}@postgres:5432/watodo
      REDIS_URL: redis://redis:6379
      BASE_URL: ${BASE_URL:-http://localhost:8080}
      APP_URL: ${APP_URL:-http://localhost:8080}
      # Security contact for /.well-known/security.txt (change this):
      SECURITY_CONTACT: ${SECURITY_CONTACT:-mailto:security@example.com}
      # Add any other variables from the configuration reference here as needed,
      # e.g. an OAuth login provider:
      # https://ohems.github.io/watodo/self-hosting/configuration
      # DISCORD_CLIENT_ID: <numeric application id>
      # DISCORD_CLIENT_SECRET: <client secret>
      # Optional: point the app at the Garage service below to enable
      # attachments and profile pictures (uncomment together with that service):
      # S3_ENDPOINT: http://garage:3900
      # S3_REGION: garage  # must match s3_region in garage.toml
      # S3_BUCKET: ${S3_BUCKET:-watodo}
      # S3_ACCESS_KEY_ID: ${S3_ACCESS_KEY_ID:-}  # "GK" + 32 hex chars
      # S3_SECRET_ACCESS_KEY: ${S3_SECRET_ACCESS_KEY:-}
      # S3_FORCE_PATH_STYLE: "true"
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_started
      # garage:
      #   condition: service_started

  postgres:
    image: postgres:17
    restart: unless-stopped
    environment:
      POSTGRES_USER: watodo
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-dbPass123}  # change this
      POSTGRES_DB: watodo
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U watodo -d watodo"]
      interval: 5s
      timeout: 3s
      retries: 12

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    volumes:
      - redis_data:/data

  # Optional: Garage, an S3-compatible object storage server for attachments
  # and profile pictures. The attachment features stay hidden in the UI until
  # the S3_* variables above are set. To enable, uncomment this service, the
  # S3_* environment variables and depends_on entry above, and the volumes
  # below, and create a garage.toml next to this compose file (see the example
  # in "Enabling attachments with Garage" further down this page).
  # The GARAGE_DEFAULT_* values are passed through from the same S3_*
  # variables, so the app and Garage always agree on the access key and bucket.
  # garage:
  #   image: dxflrs/garage:v2.6.0
  #   restart: unless-stopped
  #   volumes:
  #     - ./garage.toml:/etc/garage.toml:ro
  #     - garage_meta:/var/lib/garage/meta
  #     - garage_data:/var/lib/garage/data
  #   environment:
  #     GARAGE_DEFAULT_ACCESS_KEY: ${S3_ACCESS_KEY_ID:-}
  #     GARAGE_DEFAULT_SECRET_KEY: ${S3_SECRET_ACCESS_KEY:-}
  #     GARAGE_DEFAULT_BUCKET: ${S3_BUCKET:-watodo}
  #   command: /garage server --single-node --default-bucket

volumes:
  postgres_data:
  redis_data:
  # garage_meta:
  # garage_data:
```

Start everything:

```bash
docker compose up -d        # starts the databases and the app (waits for healthy postgres; applies pending migrations on startup)
docker compose logs -f watodo
```

The app is now at http://localhost:8080.

### Enabling attachments with Garage (optional)

To enable attachments and profile pictures, uncomment the Garage service, the
`S3_*` variables, the `depends_on` entry and the volumes as described in the
comments in the template above, create a `garage.toml` next to the compose
file with the content below, set `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`
(in the compose file or in the shell environment), and run
`docker compose up -d` again. Garage creates the matching access key and bucket
on first start from the `GARAGE_DEFAULT_*` variables.

```toml
# Minimal single-node Garage configuration for the compose template above.
# Generate the rpc_secret with: openssl rand -hex 32
metadata_dir = "/var/lib/garage/meta"
data_dir = "/var/lib/garage/data"
db_engine = "sqlite"

replication_factor = 1

rpc_bind_addr = "[::]:3901"
rpc_public_addr = "127.0.0.1:3901"
rpc_secret = "replace-with-the-generated-secret"

[s3_api]
s3_region = "garage"  # must match S3_REGION in the compose file
api_bind_addr = "[::]:3900"
```

Only the S3 API is configured here, which is all the app needs (it uses
path-style addressing, so no `root_domain` or `public_endpoint` is required).
The `[s3_web]` and `[admin]` sections, virtual-hosted-style access and
clustering are optional; see the
[Garage configuration reference](https://garagehq.deuxfleurs.fr/documentation/reference-manual/configuration/)
for all available options.

## Upgrading

```bash
docker compose pull                       # or: docker pull ohems/watodo:latest
docker compose up -d                      # restart the app with the new image (applies new migrations on startup)
```

Migrations run automatically at startup because `AUTO_MIGRATE=true` is the
default. To run them manually instead, set `AUTO_MIGRATE=false` and apply them
with `npm run migrate -w backend` (inside the container:
`docker compose run --rm watodo npm run migrate -w backend`).

## Production notes

For a real deployment, put the app behind a reverse proxy that terminates TLS and
set `BASE_URL`/`APP_URL` to the public URL; see
[Production deployment](/self-hosting/production). Back up the PostgreSQL volume
regularly (see the same page).

## Demo mode

The same image can run as a public demo instance with no databases at all: set
`DEMO_MODE=true` and the app uses an in-process PGlite database seeded with test
data that resets periodically. See [Demo mode](/self-hosting/demo-mode). Always
set resource limits on a public demo container (see the example there) so the
in-process database cannot exhaust the host.
