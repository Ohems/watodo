import { fileURLToPath } from 'node:url';
import { config as dotenvConfig } from 'dotenv';

// Load the repo-root .env (two levels up from backend/src) so the backend
// finds its configuration regardless of the working directory it is started
// from. dotenv does not override variables that are already set.
dotenvConfig({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

export const config = {
  port: Number.parseInt(process.env.PORT ?? '3000', 10),
  host: process.env.HOST ?? '0.0.0.0',
  nodeEnv: process.env.NODE_ENV ?? 'development',
  logLevel: process.env.LOG_LEVEL ?? 'info',
  logEnabled: process.env.LOG_ENABLED !== 'false',
  databaseUrl: process.env.DATABASE_URL ?? '',
  // Pending database migrations are applied automatically at startup unless
  // AUTO_MIGRATE is explicitly set to 'false'.
  autoMigrate: process.env.AUTO_MIGRATE !== 'false',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  discordClientId: process.env.DISCORD_CLIENT_ID ?? '',
  discordClientSecret: process.env.DISCORD_CLIENT_SECRET ?? '',
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
  microsoftClientId: process.env.MICROSOFT_CLIENT_ID ?? '',
  microsoftClientSecret: process.env.MICROSOFT_CLIENT_SECRET ?? '',
  baseUrl: process.env.BASE_URL ?? 'http://localhost:3000',
  // Critical-slot alert job: look-ahead window in days and run interval in minutes.
  criticalSlotAlertDays: Number.parseInt(process.env.CRITICAL_SLOT_ALERT_DAYS ?? '7', 10),
  criticalSlotAlertIntervalMinutes: Number.parseInt(
    process.env.CRITICAL_SLOT_ALERT_INTERVAL_MINUTES ?? '60',
    10,
  ),
  // Web push (VAPID) configuration. Generate a pair once with
  // `npx web-push generate-vapid-keys`. When empty, push delivery is disabled.
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? '',
  vapidSubject: process.env.VAPID_SUBJECT ?? 'mailto:admin@example.com',
  // Email delivery. MAIL_PROVIDER selects the mail backend (see
  // services/mail-providers/); empty or unknown disables email delivery.
  // MAIL_FROM is the sender address and must be verified at the provider.
  mailProvider: process.env.MAIL_PROVIDER ?? '',
  mailFrom: process.env.MAIL_FROM ?? '',
  // Public URL of the web app, used for links inside notification emails and
  // as the default allowed CORS origin.
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
  // Allowed CORS origins (comma-separated). Defaults to APP_URL: the API and
  // the SPA are usually served from the same origin (the Docker image serves
  // both on one port). Credentials are sent with CORS requests, so a wildcard
  // must never be configured here.
  corsOrigin: (process.env.CORS_ORIGIN ?? process.env.APP_URL ?? 'http://localhost:5173')
    .split(',')
    .map(origin => origin.trim().replace(/\/+$/, ''))
    .filter(origin => origin !== ''),
  // Per-provider credentials; only the selected provider's are needed.
  resendApiKey: process.env.RESEND_API_KEY ?? '',
  mailgunApiKey: process.env.MAILGUN_API_KEY ?? '',
  mailgunDomain: process.env.MAILGUN_DOMAIN ?? '',
  mailgunRegion: process.env.MAILGUN_REGION ?? 'us',
  usesendApiKey: process.env.USESEND_API_KEY ?? '',
  // Points at a self-hosted useSend instance instead of the cloud API.
  usesendBaseUrl: process.env.USESEND_BASE_URL ?? 'https://api.usesend.com',
  smtpHost: process.env.SMTP_HOST ?? '',
  smtpPort: Number.parseInt(process.env.SMTP_PORT ?? '587', 10),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER ?? '',
  smtpPass: process.env.SMTP_PASS ?? '',
  // S3-compatible object storage (AWS S3, RustFS, Garage, MinIO, ...) used
  // for attachments and profile pictures. Storage stays disabled while any of
  // the required values is empty; the frontend then hides all attachment UI.
  s3Endpoint: process.env.S3_ENDPOINT ?? '',
  s3Region: process.env.S3_REGION ?? 'us-east-1',
  s3Bucket: process.env.S3_BUCKET ?? '',
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
  // Path-style addressing (https://endpoint/bucket/key) is required by
  // RustFS/Garage/MinIO and most self-hosted servers; AWS S3 uses virtual-host
  // style by default.
  s3ForcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  // Max size of a single uploaded attachment.
  s3MaxUploadBytes: Number.parseInt(process.env.S3_MAX_UPLOAD_BYTES ?? '10485760', 10),
  // Multi-organization mode. Most deployments serve a single organization;
  // the default (MULTI_ORG unset or 'false') is single-org mode, where the
  // frontend hides the organization selector and organization name badges.
  multiOrg: process.env.MULTI_ORG === 'true',
  // When true, new users logging in for the first time are automatically
  // added to the single organization (only applies when there is exactly one
  // organization, i.e. effectively single-org deployments). Default false:
  // new users wait for an admin to approve them by adding them to an
  // organization, so non-public events stay protected.
  autoApproveUsers: process.env.AUTO_APPROVE_USERS === 'true',
  // Demo mode: the instance runs entirely on an in-process PGlite database
  // seeded with test data, resets periodically and never sends email/push
  // notifications. Mutually exclusive with normal mode: DEMO_MODE=true replaces
  // PostgreSQL and Redis entirely.
  demoMode: process.env.DEMO_MODE === 'true',
  demoResetIntervalMinutes: Number.parseInt(process.env.DEMO_RESET_INTERVAL_MINUTES ?? '30', 10),
  // The golden snapshot is rebuilt from scratch (fresh seed with current dates)
  // when it is older than this many hours, because the seed data is time-relative.
  demoSnapshotMaxAgeHours: Number.parseInt(process.env.DEMO_SNAPSHOT_MAX_AGE_HOURS ?? '24', 10),
  // Hardening: request body size cap (bytes) and request timeout (ms).
  bodyLimitBytes: Number.parseInt(process.env.BODY_LIMIT_BYTES ?? '1048576', 10),
  requestTimeoutMs: Number.parseInt(process.env.REQUEST_TIMEOUT_MS ?? '30000', 10),
  // Comma-separated list of reverse-proxy IPs/CIDRs that are trusted for
  // X-Forwarded-For. When unset, no proxy is trusted (rate-limit key is the
  // direct peer address, which cannot be spoofed).
  trustedProxyIps: process.env.TRUSTED_PROXY_IPS ?? '',
  // True when all required S3 settings are present and object storage is usable.
  s3Configured:
    (process.env.S3_ENDPOINT ?? '') !== '' &&
    (process.env.S3_BUCKET ?? '') !== '' &&
    (process.env.S3_ACCESS_KEY_ID ?? '') !== '' &&
    (process.env.S3_SECRET_ACCESS_KEY ?? '') !== '',
} as const;

export type Config = typeof config;
