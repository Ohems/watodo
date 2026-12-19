# Production deployment

Run Watodo in production with the prebuilt Docker image (`ohems/watodo`); see
[Running with Docker](/self-hosting/docker) for the container and compose setup.
To build and run from source instead, follow the
[repository README](https://github.com/Ohems/watodo#readme).

This page covers the production concerns that are specific to hosting: exposing the
container through a TLS-terminating reverse proxy, the required environment, backups,
and upgrades.

## Reverse proxy and TLS

Put the container behind a reverse proxy (Caddy, nginx, Traefik) that terminates
TLS. The container itself serves plain HTTP on port 8080. Example with Caddy for
`app.example.com`:

```caddy
app.example.com {
  reverse_proxy localhost:8080
}
```

Then set the public URLs in the environment (see
[Configuration](/self-hosting/configuration)):

```bash
BASE_URL=https://app.example.com
APP_URL=https://app.example.com
```

`BASE_URL` is used to build the OAuth redirect URLs, so it must match exactly how
users reach the app (see [OAuth login providers](/self-hosting/oauth-providers)).

## Databases

PostgreSQL 17 and Redis 7 are required. The compose template in
[Running with Docker](/self-hosting/docker) starts both next to the app; for larger
setups point `DATABASE_URL` / `REDIS_URL` at managed services instead.

## Backups

Back up PostgreSQL regularly, for example from a compose setup:

```bash
docker compose exec -T postgres pg_dump -U watodo watodo | gzip > "watodo-$(date +%F).sql.gz"
```

Redis only holds a token cache and can be recreated at any time.

## Upgrading

With the compose template:

```bash
docker compose pull                       # fetch the new image
docker compose up -d                      # restart the app with the new image (applies new migrations on startup)
```

Migrations are applied automatically at startup (`AUTO_MIGRATE=true`, the
default). With plain `docker run`, see
[Running with Docker](/self-hosting/docker#upgrading). Never edit or delete existing
migration files.

## Optional: notification delivery

In-app notifications always work if enabled by the user.
To deliver email and push notifications, configure
`MAIL_*` and `VAPID_*` as described in [Configuration](/self-hosting/configuration).

## Legal pages (privacy notice, security.txt)

The app ships a generic privacy notice at `/privacy` (linked from the login
and account pages) and an RFC 9116 security.txt at
`/.well-known/security.txt`.

With the Docker image you do not need to rebuild anything to set your own
security contact: the container generates `/.well-known/security.txt` at
startup from the `SECURITY_CONTACT` environment variable (the `Expires` field
is always one year out). With docker compose, set it in the environment of
the `watodo` service (see the template in
[Running with Docker](/self-hosting/docker)):

```yaml
    environment:
      SECURITY_CONTACT: mailto:security@yourdomain.example
```

or via the env file with `docker run --env-file .env` / compose variable
substitution (`SECURITY_CONTACT: ${SECURITY_CONTACT:-mailto:security@example.com}`).
Verify with `curl https://your-host/.well-known/security.txt`.

Before running a public instance, review the privacy notice at `/privacy`: if
you process personal data in the EU, make sure it matches your actual data
processing (the third-party providers you configured) and name your
organisation as the data controller. When running from source instead of the
image, edit `frontend/public/.well-known/security.txt` and the privacy page
content (`frontend/src/i18n/locales/`) and rebuild.
