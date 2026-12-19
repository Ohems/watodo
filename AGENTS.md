# Watodo Agent Instructions

Instructions for AI agents working in this repository. Follow them unless the
user explicitly overrides them.

## Project Overview

Watodo is a community event and responsibility management tool. It is a
monorepo with two npm workspaces:

- `backend/` - Fastify v5 REST API server (TypeScript, Node.js)
- `frontend/` - React 19 single-page application (Vite, TypeScript, Mantine)

## Tech Stack

- **Backend**: Fastify v5, TypeScript, Kysely + node-pg-migrate, PostgreSQL 17, Redis, pino, Zod v4
- **Frontend**: React 19, Vite 7, TypeScript, Mantine v9, React Router v7, Redux Toolkit
- **Tooling**: Biome (lint + format), Vitest (unit/component tests), Playwright (E2E tests)
- **Runtime**: Node.js >= 26.13.1 (see `.nvmrc`)

## Getting Started

```sh
docker compose up -d       # start PostgreSQL and Redis (development only)
docker compose --profile garage up -d watodo-garage # also start Garage (S3) for attachments
npm install                # install all workspace dependencies
cp .env.sample .env       # configure environment (repo root; the backend loads it from there)
npm run migrate -w backend # apply database migrations
npm run dev                # start both dev servers
```

The backend test suite runs against PGlite (in-process WebAssembly Postgres via
`@electric-sql/pglite`), so no Docker container or external database is needed.
`backend/tests/global-setup.ts` (Vitest globalSetup) builds a pre-migrated PGlite
snapshot once per test run and provides it to every worker via `provide()` as a
`Uint8Array` (no files are written; the forks pool transmits it over IPC).
`backend/tests/setup.ts` loads `backend/.env.test` (committed to Git, placeholder
values only), retrieves the snapshot with `inject()` and stores it in
`src/pglite-template.ts` before importing `src/database.ts`, which loads the
snapshot per test worker. Any pending migrations are applied and the permissions
table is seeded before each test file runs.
```

The backend runs on port 3000, the frontend on port 5173 (with API proxy to :3000).
API docs (Swagger) are available at `http://localhost:3000/docs` (admin permission required).

## Commands

Run from the repository root:

| Command | Description |
|---------|-------------|
| `npm run dev` | Start both backend and frontend dev servers |
| `npm run dev:backend` | Start only the backend |
| `npm run dev:frontend` | Start only the frontend |
| `npm run build` | Build both workspaces |
| `npm run build:dev` | Type-check everything (source, tests, tool configs) without emitting |
| `npm run test` | Run all unit tests (backend + frontend) |
| `npm run test:backend` | Run backend tests only |
| `npm run test:frontend` | Run frontend unit tests only |
| `npm run lint` | Lint all code with Biome |
| `npm run lint:fix` | Lint with auto-fix |
| `npm run check` | Biome check (lint + format) |
| `npm run check:fix` | Biome check with auto-fix |
| `npm run format:write` | Format all code |

Run from `backend/`:

| Command | Description |
|---------|-------------|
| `npm run migrate` | Apply pending migrations (node-pg-migrate up) |
| `npm run migrate:down` | Revert the latest migration |
| `npm run migrate:create -- <name>` | Create a new migration file |
| `npm run migrate:status` | Show migration status |
| `npm run migrate:redo` | Revert and re-apply the latest migration |
| `npm run db:reset` | Clear the database (drop and recreate the public schema) and re-apply all migrations |
| `npm run seed:permissions` | Seed the permissions table from the registry (idempotent) |
| `npm run seed:data` | Generate semi-realistic test data (only on a fresh database: exactly one user and one organization) |

Run from `frontend/`:

| Command | Description |
|---------|-------------|
| `npm run test:e2e` | Run Playwright E2E tests (builds the frontend first; for direct `npx playwright test` runs, build with `npm run build -w frontend` beforehand) |
| `npm run test:e2e:screenshots` | Regenerate the promotional screenshots in `docs/public/screenshots/` (chromium only; excluded from the normal E2E run via `testIgnore` in `playwright.config.ts`, run only when the UI changes) |
| `npm run test:e2e:headed` | Run E2E tests in headed mode |
| `npm run test:e2e:ui` | Run E2E tests with Playwright UI |
| `npm run test:all` | Run unit tests + E2E tests |
| `npm run playwright:install` | Install Playwright browsers |

## Code Conventions

### TypeScript

- **Backend**: `module: NodeNext`, `moduleResolution: NodeNext`, target `ES2023`, strict mode.
  All imports use the `.js` extension (e.g. `import { db } from '../database.js'`).
- **Frontend**: `module: ESNext`, `moduleResolution: bundler`, target `ES2022`, strict mode.
  Imports also use the `.js` extension for consistency.
- Both workspaces have `noUnusedLocals` and `noUnusedParameters` enabled.
- Use `import type` for type-only imports.
- Each workspace has two TypeScript configs:
  - `tsconfig.json` - production build (`npm run build`). Covers only the deployable
    source and emits build files (backend: `src/` to `dist/`; frontend: `src/` to
    `build/`, then Vite bundles to `dist/`). Test files are excluded.
  - `tsconfig.dev.json` - development build (`npm run build:dev`). Covers everything
    (source, tests, migrations, tool configs such as `vitest.config.ts`) with
    `noEmit`, so it never produces build files. `npm test` runs this first in each
    workspace.

### Biome (Formatting & Linting)

- Single quotes, semicolons always, 2-space indentation, trailing commas, 100 character line width.
- `useConst` and `useTemplate` are errors. `noExplicitAny` is a warning.
- `noUnusedVariables` and `noUnusedImports` are errors.
- The root `biome.json` is the base config. Each workspace's `biome.json` extends it via `"extends": "//"`.
- Always run `npm run check:fix` before finishing work.

### General

- Do not use the em dash character in code comments or markdown files. Use the basic hyphen (`-`) instead.
- Prefer `const` over `let`. Use template literals over string concatenation.
- Handle errors explicitly. Do not silently swallow exceptions.
- **Field-level validation errors.** When a validation error can be attributed to a single
  input, display it below that input via the input's `error` prop (Mantine turns the input
  outline red and renders the message underneath; the label also turns red) and, where the
  page renders its own label `Text`, colour it red (`c={fieldErrors.x ? 'red' : 'dimmed'}`),
  as in `OrgGeneralPage` and `Account`. Use a generic `Alert` only for backend errors or
  other errors that cannot be attributed to a single field. Client-side validators live in
  `frontend/src/validation.ts` as `validate*` functions taking the form data and `t`, and
  returning a `FieldErrors` map keyed by field name.
- When a comment describes the following variable or function, use a JSDoc comment
  (`/** ... */`) instead of a standard `//` comment. Only add tags like `@param` or
  `@returns` when the function is not trivial.

## Backend Architecture

The backend follows a layered architecture: routes, controllers, services, database.

```
backend/src/
├── index.ts              # Entry point: connects DB/Redis, starts server
├── app.ts                # Fastify app builder (plugins, error handlers, routes)
├── config.ts             # Environment configuration (dotenv)
├── logger.ts             # pino logger with pino-pretty in dev
├── database.ts           # Kysely instance (PostgresDialect + pg.Pool)
├── redis.ts              # ioredis client (lazy connect)
├── permissions.ts        # Registry of system-defined permissions (codes like 'admin')
├── db/
│   └── types.ts          # Kysely Database interface (all tables, snake_case)
├── schemas/
│   └── index.ts          # Zod v4 validation schemas + inferred types
├── middleware/
│   └── auth.ts           # authenticate, requirePermissions (x-token header or cookie)
├── routes/
│   ├── index.ts          # Route registration + health check
│   ├── auth.ts           # OAuth login/callback routes per provider + logout
│   ├── users.ts          # User CRUD routes
│   ├── events.ts         # Event series, occurrences, work role slots, comments routes
│   ├── calendars.ts      # Calendar routes
│   ├── notifications.ts  # Notification routes
│   ├── organizations.ts  # Organization, team, site/room routes
│   ├── roles.ts          # Role + role assignment routes (organization scoped)
│   ├── sites.ts          # Site routes
│   ├── rooms.ts          # Room routes
│   ├── teams.ts          # Team routes
│   ├── work-roles.ts     # Work role catalog routes
│   ├── certifications.ts # Certification routes
│   └── user-work-roles.ts # User work role / certification routes
├── controllers/          # Request handlers (parse input, call services, send response)
├── jobs/                 # Scheduled jobs started from index.ts (e.g. critical-slot-alerts)
└── services/             # Business logic (database queries via Kysely)
    ├── auth-providers/   # OAuth provider logic, one file per provider
    │   ├── index.ts      # Provider registry + lookup (SUPPORTED_PROVIDERS, getProvider)
    │   ├── types.ts      # AuthProviderDefinition interface
    │   ├── shared.ts     # Shared OAuth HTTP helpers (token exchange, profile fetch)
    │   ├── discord.ts    # Discord OAuth provider
    │   ├── google.ts     # Google OAuth provider
    │   └── microsoft.ts  # Microsoft OAuth provider
    ├── mail-providers/   # Email delivery backends, one file per provider (selected by MAIL_PROVIDER)
    │   ├── index.ts      # Registry + getConfiguredMailProvider() (null = email disabled)
    │   ├── types.ts      # MailProviderDefinition interface (sendMail, isConfigured)
    │   ├── resend.ts     # Resend HTTP API
    │   ├── mailgun.ts    # Mailgun HTTP API
    │   ├── usesend.ts    # useSend HTTP API (cloud or self-hosted via USESEND_BASE_URL)
    │   └── smtp.ts       # SMTP via nodemailer (optional dependency, lazy import)
    ├── email-service.ts  # deliverEmailIfEnabled: renders + sends notification emails
    └── push-service.ts   # deliverPushIfEnabled: web push delivery via web-push
```

`backend/scripts/` holds one-off CLI scripts run with tsx (e.g. `seed-permissions.ts`,
run via `npm run seed:permissions`, and `seed-data.ts`, run via `npm run seed:data`).

### Key patterns

- **Database queries**: All queries go through the Kysely `db` instance from `database.ts`.
  Table types are in `db/types.ts` using snake_case column names. Use `db.selectFrom()`,
  `db.insertInto()`, `db.updateTable()`, `db.deleteFrom()` with `.returningAll()` where needed.
- **Transactions**: Use `db.transaction().execute(async tx => { ... })` for multi-step operations.
- **Validation**: Controllers parse request bodies/queries with Zod schemas from `schemas/index.ts`.
  Zod errors are caught by the global error handler and return 400.
- **Auth**: Routes use `requirePermissions(...)` as a `preHandler`. The middleware reads the
  `x-token` header (or the `token` cookie), resolves the user and their effective permissions,
  and attaches them to the request as `request.auth` (`{ token, user, permissions }`).
  Permissions are defined by the system (see `permissions.ts`; the initial migration
  and `npm run seed:permissions` seed the `permissions` table from it), granted to organization-specific roles (`roles` + `role_permissions`), and
  assigned to users (`user_roles`, optionally scoped to a team). A user's
  effective permissions are the union of the permissions of all roles they hold in organizations
  they belong to. The `admin` permission bypasses all checks. Users can have multiple linked
  authentication accounts (`auth_accounts`) from Discord, Google or Microsoft; the OAuth logic
  for each provider lives in its own file under `services/auth-providers/` and is wired together
  by the registry in `services/auth-providers/index.ts`. When the first user ever logs in (the
  `users` table was empty), `handleNewLogin` creates a default organization and makes that user
  an admin of it (an `Admin` role with the `admin` permission, assigned in the same transaction).
- **Logging**: Use `createLogger('name')` from `logger.ts` to get a child logger.
  Available levels: `fatal`, `error`, `warn`, `info`, `debug`, `trace` (NOT `silly`; pino uses `trace`).

### API Endpoints

- `GET /api/health` - Health check (no auth)
- `GET /api/v1/instance-config` - Instance-level settings (`{ multiOrg }`; no auth). The frontend uses it to hide the organization selector and organization name badges when the instance runs in single-org mode (`MULTI_ORG` unset/false, the default)
- `GET /api/v1/auth/providers` - List supported auth providers (no auth)
- `GET /api/v1/locales/:lng` - Server-owned locale bundle for a supported language (`en-GB`, `en-US`, `fi`; no auth). Currently contains the `notifications` message templates; the frontend merges them into its i18n resources and renders notifications with them
- `GET /api/v1/auth/:provider/login` - Start OAuth flow (discord, google, microsoft)
- `GET /api/v1/auth/:provider/callback` - OAuth callback
- `POST /api/v1/auth/:provider/link` - Start an OAuth flow that connects another login method to the current account (auth required)
- `POST /api/v1/auth/logout` - Logout (POST only, so it cannot be triggered by a cross-site navigation)
- `GET /api/v1/users` - List users with permissions (paginated, `user-management:read`)
- `GET /api/v1/users/list` - Simple user list (id + name, auth required). With `start`/`end` ISO-datetime query params, each item also has `hasAbsence` (an absence overlaps that range), used to mark unavailable users in the assignment dropdown, and `assignmentCount` (work role assignments overlapping that range, used by the staffing view)
- `GET /api/v1/organizations/:organizationId/staffing/workload` - Per-user staffing workload of an organization over `start`/`end` (optional `siteId`/`roomId`/`teamId` filters; `events:read`): each member has `assignmentCount`, `hours` (sum of effective occurrence durations), `criticalAssignmentCount`, `hasAbsence` and weekly `weeks` buckets for the workload matrix on the staffing page
- `GET /api/v1/users/@me` - Current user with permissions (auth required)
- `PATCH /api/v1/users/@me` - Update own personal information (auth required)
- `DELETE /api/v1/users/@me` - Delete own account (auth required)
- `GET /api/v1/users/@me/auth-accounts` - List connected login methods (auth required)
- `DELETE /api/v1/users/@me/auth-accounts/:provider` - Disconnect a login method (auth required)
- `GET /api/v1/users/@me/sessions` - List the current user's login sessions (devices): `id`, `userAgent`, `createdAt`, `lastUsedAt` (updated throttled on each authenticated request) and `isCurrent`; raw tokens are never exposed (auth required)
- `DELETE /api/v1/users/@me/sessions/:sessionId` - Revoke one of the current user's sessions, e.g. a lost device (auth required)
- `POST /api/v1/users/@me/sessions/revoke-all` - Revoke all of the current user's sessions except the current one, returning `{ success, revoked }` (auth required)
- `GET /api/v1/users/@me/notification-preferences` - List the current user's notification preferences: every configurable catalog message key (all except `welcome`) crossed with every channel (`in_app`/`email`/`push`), stored rows or channel defaults, each entry carrying its settings `category` (`general` = sent to everyone, `management` = sent only to event/team managers; see `notificationMessageKeyCategories` in `src/i18n/messages.ts`) (auth required)
- `PATCH /api/v1/users/@me/notification-preferences/:messageKey/:channel` - Set one preference, body `{ enabled }` (auth required)
- `GET /api/v1/notifications/mail-status` - Whether email delivery is configured server-side (`{ configured, provider }`); the Account notification settings show a note when it is not (auth required)
- `GET /api/v1/push/vapid-public-key` - The configured VAPID public key the browser needs for `pushManager.subscribe()` (auth required)
- `GET /api/v1/users/@me/push-subscriptions` - List the current user's web push subscriptions (browser/device endpoints) (auth required)
- `POST /api/v1/users/@me/push-subscriptions` - Register a push subscription, body = `PushSubscription.toJSON()` (`{ endpoint, keys: { p256dh, auth }, userAgent? }`); the endpoint is unique across users, re-registering re-points it at the current user (auth required)
- `DELETE /api/v1/users/@me/push-subscriptions/:subscriptionId` - Delete one of the current user's push subscriptions (auth required)
- `GET /api/v1/users/@me/calendar-feed-token` - The current user's calendar feed token (`{ calendarFeedToken: string }`; generated on first call, never null) (auth required)
- `POST /api/v1/users/@me/calendar-feed-token/rotate` - Generate a new calendar feed token, immediately invalidating the old one (auth required)
- `GET /api/v1/calendar-feed.ics` - Personal iCalendar feed (RFC 5545, `text/calendar`) of the occurrences relevant to the user, for subscribing in Google Calendar and other calendar apps. Authenticated by the dedicated per-user `calendar_feed_token` in the `token` query param (calendar clients cannot send headers). Query params: `scope` (`all`/`team`/`mine`/`involved`, default `involved`) and optional `start`/`end` ISO datetimes (default about 6 months back to 12 months ahead); the feed is limited to the organizations the user belongs to. Each VEVENT's `DESCRIPTION` lists the work role slots with their assignees (or `unfilled`); cancelled occurrences are omitted so subscribers drop them
- `GET /api/v1/public-calendar-feed.ics` - Public iCalendar feed of one organization (no auth, strictly rate limited to 20 requests/minute per IP): all `is_public` (and visible) series of the required `organizationId` query param, optionally restricted to specific series via `seriesId` (comma-separated IDs) and `start`/`end`
- `GET /api/v1/users/:userId` - Get user with permissions (`user-management:read`)
- `PATCH /api/v1/users/:userId` - Update user (`user-management:write`)
- `DELETE /api/v1/users/:userId` - Delete user (`user-management:write`)
- `GET /api/v1/organizations` - List the current user's organizations (auth required)
- `GET /api/v1/organizations/:organizationId` - Get organization details (members only)
- `PATCH /api/v1/organizations/:organizationId` - Update organization details (`organization:write`)
- `GET /api/v1/event-series` - List event series (`events:read`, requires `organizationId` query)
- `POST /api/v1/event-series` - Create event series (`events:write`; body may include `siteId`/`roomId`/`reserveWholeSite`; the response carries a `conflicts` warning array listing overlapping bookings in the same room/site)
- `GET /api/v1/event-series/management` - Paginated series list for the management view (`events:read`)
- `GET /api/v1/event-series/occurrences` - Occurrences in a time range (used by calendars, the Home page and the staffing page; `events:read`). Each occurrence includes `isParticipant`, `isManager`, `workRoleSlots` (per-slot status indicators), `managedUnfilledCriticalSlots` for the requesting user and info slot summary counts (`infoSlotCount`, `filledInfoSlotCount`). The `scope` filter accepts `all`, `mine` (assigned to a slot), `team` (series linked to one of the user's teams) and `involved` (participant or manager; used by the Home page). `unfilledOnly`/`criticalOnly` (booleans) restrict to non-cancelled occurrences with unfilled (critical) slots for the staffing view
- `GET /api/v1/event-occurrences/:occurrenceRef` - Single occurrence detail by ref (numeric ID or `tmp:{seriesId}:{isoStart}`; `events:read`). Besides work role slots and comments, the detail includes `infoSlots` (occurrence-level when materialized, otherwise parent), `parentInfoSlots`, `occurrenceInfoSlots` and `missingParentInfoSlots`
- `POST /api/v1/event-occurrences/:occurrenceRef/materialize` - Materialize a tmp ref into a stable numeric ID, inheriting parent slots (`events:write`). Returns `{ occurrenceId, conflicts }` where `conflicts` lists overlapping bookings of the occurrence's effective time range (`events:write`)
- `POST /api/v1/event-occurrences/:occurrenceRef/import-slots` - Import parent series slots into a materialized occurrence (`events:write`)
- `GET/POST /api/v1/event-occurrences/:eventOccurrenceId/work-roles` - List/create occurrence-level slots (numeric ID required; `events:read`/`events:write`)
- `PATCH/DELETE /api/v1/event-occurrences/:eventOccurrenceId/work-roles/:workRoleId` - Update/delete occurrence slot (never touches parent slots)
- `POST /api/v1/event-occurrences/:eventOccurrenceId/work-roles/:workRoleId/assignments` - Assign user to occurrence slot (`events:write`)
- `DELETE /api/v1/event-occurrences/:eventOccurrenceId/work-roles/:workRoleId/assignments/:assignmentId` - Unassign (`events:write`)
- `GET/POST /api/v1/event-occurrences/:eventOccurrenceId/comments` - List/create occurrence comments
- `PATCH/DELETE /api/v1/event-occurrences/:eventOccurrenceId/comments/:commentId` - Update/delete occurrence comment (author only)
- `POST /api/v1/event-occurrences/:occurrenceRef/import-info-slots` - Import parent series info slots into a materialized occurrence (`events:write`)
- `GET /api/v1/event-occurrences/:eventOccurrenceId/info-slots` - List occurrence-level info slots (numeric ID required; `events:read`)
- `PATCH /api/v1/event-occurrences/:eventOccurrenceId/info-slots/:infoSlotId` - Set the filled value of an occurrence info slot (value only; info slots cannot be added/deleted per occurrence; a parent slot ID resolves to its inherited occurrence copy; `events:write`)
- `GET /api/v1/event-series/:seriesId` - Get series (`events:read`)
- `GET /api/v1/event-series/:seriesId/management` - Get series with site/room/teams (`events:read`)
- `PATCH /api/v1/event-series/:seriesId` - Update series (`events:write`; body may include `siteId`/`roomId`/`reserveWholeSite`; response carries `conflicts`)
- `PATCH /api/v1/event-series/:seriesId/config` - Update site/room/team assignments (`events:write`; response carries `conflicts`)
- `DELETE /api/v1/event-series/:seriesId` - Delete series (`events:write`)
- `POST /api/v1/event-series/:seriesId/clone` - Clone series with a new schedule (`events:write`; body requires `start` and `recurrence` (null = one-off), all other fields optional and inherited from the source; copies the parent work role slots with assignments, info slots, team links and series comments; response carries `conflicts`)
- `GET /api/v1/event-series/:seriesId/occurrences` - Occurrences of one series in a range (`events:read`)
- `GET /api/v1/event-series/:seriesId/occurrences/:occurrenceStart` - Single occurrence detail (`events:read`)
- `POST /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/cancel` - Cancel occurrence (`events:write`; body `{ following?: boolean }` - with `following: true` the occurrence and all following ones are cancelled and the series is truncated just before it)
- `POST /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/reschedule` - Reschedule occurrence (`events:write`; response carries `conflicts` for the rescheduled range)
- `POST /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/split` - Split series at occurrence (`events:write`; the new series is linked via `split_from_series_id` and inherits the parent template - work role slots with assignments, info slots, team links, comments; response carries `conflicts` of the new series)
- `DELETE /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/exception` - Restore occurrence (`events:write`)
- `GET /api/v1/event-series/:seriesId/exceptions` - List cancelled/rescheduled occurrences, paginated via `page`/`limit` query params, returning `{ items, total, page, limit }` (`events:read`)
- `GET /api/v1/event-series/:seriesId/work-roles` - List work role slots (`events:read`, optional `occurrenceStart` query)
- `POST /api/v1/event-series/:seriesId/work-roles` - Create slot (`events:write`; body may include `occurrenceId`, `isCritical`, `workRoleId`)
- `PATCH /api/v1/event-series/:seriesId/work-roles/:workRoleId` - Update slot (`events:write`)
- `DELETE /api/v1/event-series/:seriesId/work-roles/:workRoleId` - Delete slot (`events:write`)
- `GET /api/v1/event-series/:seriesId/work-roles/:workRoleId/assignment-candidates` - Users as assignment candidates for a slot (`events:read`): each carries `hasAbsence` (when `start`/`end` are given), `hasWorkRole`, `isQualified`, `missingCertifications` (missing or expired required certifications with `expiredDate`) computed against the slot's `work_role_id`, and `assignmentCount`/`workloadHours` (the user's assignments overlapping `start`/`end`, for workload-aware sorting in the assign dropdown); works for parent and occurrence-level slots
- `POST /api/v1/event-series/:seriesId/work-roles/:workRoleId/assignments` - Assign user to slot (`events:write`)
- `POST /api/v1/event-series/:seriesId/work-roles/:workRoleId/assignments/bulk` - Assign one user to the same slot across many occurrences at once (`events:write`; body `{ userId, occurrenceStarts[] }`; materializes each occurrence and assigns the inherited occurrence-level copy, never the parent slot; returns per-occurrence `assigned`/`already-assigned` results)
- `DELETE /api/v1/event-series/:seriesId/work-roles/:workRoleId/assignments/:assignmentId` - Unassign user (`events:write`)
- `GET /api/v1/event-series/:seriesId/info-slots` - List parent (series-level) info slots (`events:read`, optional `occurrenceStart` query)
- `POST /api/v1/event-series/:seriesId/info-slots` - Create parent info slot (`events:write`; body: `title`, optional `description`, `value` default)
- `PATCH /api/v1/event-series/:seriesId/info-slots/:infoSlotId` - Update parent info slot (`events:write`)
- `DELETE /api/v1/event-series/:seriesId/info-slots/:infoSlotId` - Delete parent info slot (`events:write`; occurrence copies are kept, their inherited reference becomes NULL)
- `GET /api/v1/event-series/:seriesId/comments` - List comments (`events:read`)
- `POST /api/v1/event-series/:seriesId/comments` - Add comment (`events:write`)
- `PATCH /api/v1/event-series/:seriesId/comments/:commentId` - Update comment (author only, `events:write`)
- `DELETE /api/v1/event-series/:seriesId/comments/:commentId` - Delete comment (author only, `events:write`)
- `GET /api/v1/organizations/:organizationId/teams` - List teams with leader, assigned work roles and assigned event series (paginated, `team-management:read`)
- `POST /api/v1/organizations/:organizationId/teams` - Create team (`team-management:write`; body may include `teamLeaderId`, `workRoleIds`, `eventSeriesIds`)
- `GET /api/v1/organizations/:organizationId/teams/:teamId` - Get team (`team-management:read`)
- `PATCH /api/v1/organizations/:organizationId/teams/:teamId` - Update team, including leader/work roles/event series (`team-management:write`)
- `DELETE /api/v1/organizations/:organizationId/teams/:teamId` - Delete team (`team-management:write`)
- `GET /api/v1/organizations/:organizationId/teams/:teamId/members` - List team members, each with `hasActiveAbsence` (`team-management:read`)
- `POST /api/v1/organizations/:organizationId/teams/:teamId/members` - Add team member, optionally with the manager toggle (`team-management:write`)
- `PATCH /api/v1/organizations/:organizationId/teams/:teamId/members/:userId` - Update team member, e.g. toggle `isManager` (`team-management:write`)
- `DELETE /api/v1/organizations/:organizationId/teams/:teamId/members/:userId` - Remove team member (`team-management:write`)

Team-scoped routes (get/update team, members) also accept users who have the manager toggle (`team_members.is_manager`) on that specific team, even without organization-wide team-management permissions; the team list then shows only the teams they manage. Creating and deleting teams always requires organization-wide `team-management:write`.
- `GET /api/v1/organizations/:organizationId/roles` - List roles with permissions (`role-management:read`)
- `POST /api/v1/organizations/:organizationId/roles` - Create role (`role-management:write`)
- `PATCH /api/v1/organizations/:organizationId/roles/:roleId` - Update role (`role-management:write`)
- `DELETE /api/v1/organizations/:organizationId/roles/:roleId` - Delete role (`role-management:write`)
- `GET /api/v1/organizations/:organizationId/roles/:roleId/assignments` - List role assignments (`role-management:read`)
- `POST /api/v1/organizations/:organizationId/roles/:roleId/assignments` - Assign role to user, optionally scoped to a team (`role-management:write`)
- `DELETE /api/v1/organizations/:organizationId/roles/:roleId/assignments/:assignmentId` - Remove role assignment (`role-management:write`)
- `GET /api/v1/organizations/:organizationId/sites` - List sites (paginated, `site-management:read`)
- `GET /api/v1/organizations/:organizationId/sites/all` - List all sites (no pagination, `site-management:read`)
- `POST /api/v1/organizations/:organizationId/sites` - Create site (`site-management:write`)
- `GET /api/v1/organizations/:organizationId/sites/:siteId` - Get site (`site-management:read`)
- `PATCH /api/v1/organizations/:organizationId/sites/:siteId` - Update site (`site-management:write`)
- `DELETE /api/v1/organizations/:organizationId/sites/:siteId` - Delete site and its rooms (`site-management:write`)
- `GET /api/v1/organizations/:organizationId/sites/:siteId/rooms` - List rooms in a site (paginated, `room-management:read`)
- `GET /api/v1/organizations/:organizationId/sites/:siteId/rooms/all` - List all rooms in a site (`room-management:read`)
- `POST /api/v1/organizations/:organizationId/sites/:siteId/rooms` - Create room (`room-management:write`)
- `GET /api/v1/organizations/:organizationId/sites/:siteId/rooms/:roomId` - Get room (`room-management:read`)
- `PATCH /api/v1/organizations/:organizationId/sites/:siteId/rooms/:roomId` - Update room (`room-management:write`)
- `DELETE /api/v1/organizations/:organizationId/sites/:siteId/rooms/:roomId` - Delete room (`room-management:write`)
- `GET /api/v1/organizations/:organizationId/rooms` - List all rooms in an organization, optionally filtered by `siteId` (`room-management:read`)
- `GET /api/v1/organizations/:organizationId/rooms/all` - List all rooms in an organization, optionally filtered by `siteId` (`room-management:read`)
- `GET /api/v1/organizations/:organizationId/work-roles` - List work roles (paginated, `work-role-management:read`)
- `GET /api/v1/organizations/:organizationId/work-roles/all` - List all work roles (no pagination, `work-role-management:read`)
- `POST /api/v1/organizations/:organizationId/work-roles` - Create work role (`work-role-management:write`)
- `GET /api/v1/organizations/:organizationId/work-roles/:workRoleId` - Get work role with required certifications and assigned users (`work-role-management:read`)
- `PATCH /api/v1/organizations/:organizationId/work-roles/:workRoleId` - Update work role (`work-role-management:write`)
- `DELETE /api/v1/organizations/:organizationId/work-roles/:workRoleId` - Delete work role (`work-role-management:write`)
- `GET /api/v1/organizations/:organizationId/work-roles/:workRoleId/users` - List users assigned to a work role (`work-role-management:read`)
- `GET /api/v1/organizations/:organizationId/work-roles/:workRoleId/certifications` - List required certifications for a work role (`work-role-management:read`)
- `POST /api/v1/organizations/:organizationId/work-roles/:workRoleId/certifications` - Link a certification to a work role (`work-role-management:write`)
- `DELETE /api/v1/organizations/:organizationId/work-roles/:workRoleId/certifications/:certificationId` - Unlink a certification from a work role (`work-role-management:write`)
- `GET /api/v1/organizations/:organizationId/certifications` - List certifications (paginated, `certification-management:read`)
- `GET /api/v1/organizations/:organizationId/certifications/all` - List all certifications (no pagination, `certification-management:read`)
- `POST /api/v1/organizations/:organizationId/certifications` - Create certification (`certification-management:write`)
- `GET /api/v1/organizations/:organizationId/certifications/:certificationId` - Get certification (`certification-management:read`)
- `PATCH /api/v1/organizations/:organizationId/certifications/:certificationId` - Update certification (`certification-management:write`)
- `DELETE /api/v1/organizations/:organizationId/certifications/:certificationId` - Delete certification (`certification-management:write`)
- `GET /api/v1/organizations/:organizationId/my/work-roles` - List current user's work roles (auth required)
- `POST /api/v1/organizations/:organizationId/my/work-roles` - Add a work role to self (auth required)
- `DELETE /api/v1/organizations/:organizationId/my/work-roles/:userWorkRoleId` - Remove a work role from self (auth required)
- `GET /api/v1/organizations/:organizationId/my/certifications` - List current user's certifications (auth required)
- `POST /api/v1/organizations/:organizationId/my/certifications` - Add a certification to self (auth required)
- `DELETE /api/v1/organizations/:organizationId/my/certifications/:userCertificationId` - Remove a certification from self (auth required)
- `GET /api/v1/organizations/:organizationId/users/:userId/work-roles` - List a user's work roles (`work-role-management:read`)
- `POST /api/v1/organizations/:organizationId/users/:userId/work-roles` - Add a work role to a user (`work-role-management:write`)
- `PATCH /api/v1/organizations/:organizationId/users/work-roles/:userWorkRoleId` - Update a user's work role (e.g. mark qualified, `work-role-management:write`)
- `DELETE /api/v1/organizations/:organizationId/users/work-roles/:userWorkRoleId` - Remove a work role from a user (`work-role-management:write`)
- `GET /api/v1/organizations/:organizationId/users/:userId/certifications` - List a user's certifications (`work-role-management:read`)
- `GET /api/v1/organizations/:organizationId/users/:userId/event-assignments` - Paginated event occurrences the user is assigned to, with the assigned roles; optional `start`/`end` date span (defaults to one month back and forward from now), `page`, `limit` (`events:read`)
- `POST /api/v1/organizations/:organizationId/users/:userId/certifications` - Add a certification to a user (`work-role-management:write`)
- `DELETE /api/v1/organizations/:organizationId/users/certifications/:userCertificationId` - Remove a certification from a user (`work-role-management:write`)

## Frontend Architecture

```
frontend/src/
├── main.tsx              # Entry point (Redux Provider + Router); also registers the service worker
├── push.ts               # Web push helpers (subscribe/unsubscribe via the service worker)
├── App.tsx               # Route definitions
├── api/
│   └── index.ts          # RTK Query api (createApi): queries, mutations, cache tags
├── types/
│   └── index.ts          # TypeScript types (User, Organization, etc.)
├── store/
│   ├── index.ts          # Redux store configuration (api reducer + middleware)
│   ├── organization-slice.ts # Active organization selection (persisted to localStorage)
│   └── session.ts        # logout / deleteCurrentUser thunks (clear token + api state)
├── hooks/
│   └── redux.ts          # Typed useAppDispatch / useAppSelector
├── components/
│   ├── NavBar/           # Top navigation bar
│   ├── Calendar/         # react-big-calendar wrapper
│   ├── EditField/        # Inline edit field
│   ├── EventSeriesDialog/ # Create/edit/split event series dialog
│   ├── UserCard/         # User card component
│   ├── EventAssignmentsCard/ # Event occurrences a user is assigned to (date-span filter + pagination; used on /profile and /organization/users/:userId)
│   ├── ToolbarButton/    # Toolbar button
│   └── NavigationButton/ # Navigation button
└── pages/
    ├── Home/             # Dashboard: notifications + upcoming events (default route)
    ├── Events/           # CalendarPage (calendar view), EventManagementPage (series list),
    │                     # EventConfigPage (series cards: general info, work role slots, info slots,
    │                     # schedule, location, teams), EventOccurrencePage
    │                     # (single event instance: readiness, work role slots, assignees, info slots,
    │                     # comments), StaffingPage (staffing overview: occurrences with expandable
    │                     # rows, unfilled slots, workload matrix, available volunteers)
    ├── UserList/         # User list (Contacts)
    ├── UserProfile/      # User profile detail
    ├── Account/          # Account page: preferences, notification settings, calendar feed,
    │                     # login methods, devices (sessions), account deletion
    ├── Profile/          # Personal profile: personal information, work roles, certifications
    ├── Teams/            # Team list + team management
    ├── Organization/     # Org general, sites/rooms, work roles, users
    ├── ErrorPage/        # Error page (uses useRouteError)
    ├── Login/            # Login screen (shown when unauthenticated)
    ├── Privacy/          # Public privacy notice at /privacy (reachable without auth)
    └── NoOrganizationPage/ # Shown when user has no organization
```

### Key patterns

- **PWA / web push**: `frontend/public/manifest.webmanifest` + the icons in
  `public/favicons/` make the app installable; `public/sw.js` (a static
  passthrough fetch plus `push`/`notificationclick` handlers, registered in
  `main.tsx`) enables installability and web push. Playwright runs with
  `serviceWorkers: 'block'` so `page.route` mocks are not bypassed by the
  worker; push UI tests stub the browser push APIs via `page.addInitScript`.
- **State management**: Redux Toolkit. The store holds the RTK Query api reducer
  (with `api.middleware`) and the organization slice. Use `useAppDispatch` and
  `useAppSelector` from `hooks/redux.ts` (typed wrappers).
- **API calls**: All API calls go through the RTK Query api defined with
  `createApi` in `api/index.ts`. Components use the generated hooks
  (`useGetCurrentUserQuery`, `useUpdateTeamMutation`, ...); RTK Query deduplicates
  concurrent requests for the same cache key and caches results, so `React.StrictMode`
  double effects do not cause duplicate requests. Queries declare `providesTags`
  and mutations `invalidatesTags` for automatic refetching. Auth is cookie-only:
  the backend sets an httpOnly `token` cookie on login (and clears it on logout),
  and same-origin requests send it automatically, so the token is never stored in
  localStorage. Use `skipToken` as the hook argument to skip a query conditionally,
  and `getApiErrorMessage(error)` to display a mutation/query error.
- **Loading and error states**: Every page or component that displays data fetched from the
  backend must render all three query states explicitly instead of showing empty data. While a
  request is still pending (`isLoading` with no data yet) show a loading indicator (e.g. a
  Mantine `Loader` or `Skeleton`), not an empty list or an empty calendar. When the request
  fails (`isError`, e.g. connection lost or backend down) show a clear error message (e.g. a
  Mantine `Alert` stating that the data is unavailable because the server could not be reached)
  instead of silently rendering empty data. Only a successful response renders the data, and a
  genuinely empty result gets its own explicit empty-state message. Never collapse an error
  into an empty array (e.g. `data?.items ?? (isError ? [] : null)`).
- **Authentication gate**: `App.tsx` fetches the current user via
  `useGetCurrentUserQuery`. While the check is pending a spinner is shown;
  unauthenticated users are greeted with the `Login` page (provider buttons
  linking to `/api/v1/auth/:provider/login`) instead of the app. Logging out
  (`logout` thunk in `store/session.ts`) clears the token and resets the api
  state, which makes the current-user query fail and shows the login page.
- **Routing**: React Router v7 with `createBrowserRouter`. Routes are defined in `App.tsx`.
- **UI**: Mantine v9 components. Use the `style` prop or Mantine style props for styling.
- **Components**: Each component lives in its own folder with an `index.ts` barrel export.

## Database

- **ORM**: Kysely (type-safe SQL query builder). No Prisma.
- **Migrations**: node-pg-migrate. Migration files live in `backend/migrations/`.
- **Schema**: tables covering users, authentication accounts (multi-provider),
  access tokens, records, permissions, roles, role permissions, user roles,
  organizations, teams (with an optional team leader; one or more work roles
  are assigned via the `team_work_roles` join table and one or more event series
  via `event_series_teams`), team members (with an `is_manager` toggle granting
  management of that specific team), sites (physical locations), rooms (within sites),
  calendars, work roles (the role catalog), certifications,
  user work roles (availability/qualification), user certifications,
  certification work roles (mandatory certifications per role),
  event series, event occurrences, event work roles (slots), event work role
  assignments, event info slots (form-like text fields on a series, inherited
  per occurrence on materialization; only the value is editable per occurrence),
  and event comments.
  Notifications store their message language-neutrally as `message_key` +
  `params` (jsonb): `message_key` is a key into the backend message catalog
  (`backend/src/i18n/`, per-language templates with `{{placeholder}}` params,
  validated by the zod registry in `src/i18n/messages.ts`). The in-app list is
  rendered client-side from the bundle served by `GET /api/v1/locales/:lng`;
  email/push delivery renders it server-side with `renderNotificationMessage`
  in the recipient's `users.language`. Per-user delivery toggles live in
  `notification_preferences` (one row per user + message key + channel; absent
  rows use the channel default: only in-app is on, email and push are opt-in).
  The in-app channel is enforced when the notification row is inserted. Push
  delivery (`web-push`, VAPID keys from `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/
  `VAPID_SUBJECT`) and email delivery (mail provider selected by `MAIL_PROVIDER`,
  see `services/mail-providers/`) both happen right after the row insert via
  `deliverPushIfEnabled`/`deliverEmailIfEnabled`, so they are gated by the in-app
  insert and its dedup key; delivery errors are logged, never thrown. Push
  endpoints answering 404/410 are removed from `push_subscriptions` (one row per
  browser/device endpoint, endpoint unique across users).
  Events can be assigned to a site (optionally reserving the whole site)
  and/or a specific room within a site. Booking conflict detection: every
  write that can change a booking (series create/update, config update, split,
  occurrence reschedule/materialize) expands the affected occurrences and
  reports overlaps with other series of the same organization that share the
  same room, or where either side reserves the whole site, as a `conflicts`
  warning array on the response (the write itself is not rejected).
- **Occurrence model**: `event_series` is expanded on the fly by the recurrence
  engine; individual instances are materialized into `event_occurrences` on
  first write (slot, comment, or cancel/reschedule). `event_occurrences` carries
  the stable ID used in URLs plus `is_cancelled`/`override_start`/`override_end`.
  `event_work_roles` slots with `event_occurrence_id` NULL are the parent
  template; materialization copies them to occurrence-level slots tracked by
  `inherited_from_work_role_id` (re-import never duplicates, never deletes).
  `event_info_slots` works the same way for form-like text fields: parent rows
  (NULL `event_occurrence_id`) are the template, materialization/import copies
  them to occurrence-level rows tracked by `inherited_from_info_slot_id`, and
  only the occurrence copy's `value` may be edited (no add/delete per occurrence).
- **Event participation and management**: a user is a *participant* of an event
  (series or occurrence) if they are assigned to one of its work role slots
  (a series-wide slot covers every occurrence; an occurrence-level slot only
  that occurrence). A user is a *manager* of an event series if they are the
  team leader or a manager member (`team_members.is_manager`) of a team that
  is connected to the series (`event_series_teams`). If the teams they manage
  have work roles assigned (`team_work_roles`), the user is considered a
  manager of those specific work roles for the connected event series. The
  occurrences list endpoint reports these as `isParticipant` / `isManager` per
  occurrence and flags critical, unfilled slots of managed work roles in
  `managedUnfilledCriticalSlots`; the Home page "Upcoming events" card uses
  `scope=involved` to show only occurrences the user participates in or manages.
- **Auth tables**: `permissions` holds the system-defined permission codes;
  `auth_accounts` links users to provider accounts (discord, google, microsoft);
  `roles` belong to an organization and are granted permissions via
  `role_permissions`; `user_roles` assigns roles to users and can be scoped to
  a team.
- **Table types**: Defined in `backend/src/db/types.ts` using snake_case column names
  (e.g. `provider_account_id`, `created_at`). Use `Generated<T>` for auto-generated columns.

### Migration workflow

1. Create a migration: `npm run migrate:create -w backend -- <name>`
2. Edit the migration file in `backend/migrations/`
3. Apply it: `npm run migrate -w backend`
4. Never edit or delete existing migration files. Exception: while the schema is still being reworked, the initial migration `001_init.ts` may be edited in place, but then the development database must be rebuilt with `npm run db:reset` (node-pg-migrate records `001_init` as applied and never re-runs it on an existing database). (The PGlite test snapshot is rebuilt automatically by `tests/global-setup.ts` on every test run.)

## Testing

Group backend tests by the endpoint or entity type they test: a top-level `describe`
block per entity (for example `Events API` or `Calendars API`) containing one
nested `describe` block per endpoint, named with the exact endpoint path (for
example `describe('GET /api/v1/event-series/occurrences')`). Do not invent
plain-text descriptions for endpoint groups, and do not group tests by a
cross-cutting concern: a test that spans several endpoints (like organization
scoping across the occurrences, event series, calendar and management
endpoints) must be split so that each test lives in the describe of the
endpoint it tests.

Group frontend tests by the page or component being tested, for example `AccountPage`.

### Backend (Vitest)

- Tests live in `backend/tests/`.
- API tests use Fastify's `app.inject()` for HTTP testing without a running server.
- Run: `npm run test -w backend`
- Integration tests run against PGlite (`@electric-sql/pglite`), an in-process
  WebAssembly Postgres. No Docker container or external database is needed.
  `backend/src/database.ts` creates a PGlite instance when `NODE_ENV=test` and
  wires it into Kysely via the built-in `PGliteDialect`. `tests/global-setup.ts`
  (Vitest globalSetup) builds a pre-migrated snapshot once per test run and
  calls `project.provide('pgliteTemplate', snapshot)` with the snapshot as a
  `Uint8Array` (gzip tarball from `dumpDataDir`); no file is written. The forks
  pool sends the provided context to each worker over IPC with advanced (v8)
  serialization, which preserves typed arrays. `tests/setup.ts` reads it with
  `inject('pgliteTemplate')`, stores it in `src/pglite-template.ts`, then imports
  `src/database.ts`, which loads the snapshot via PGlite's `loadDataDir` (~350ms)
  instead of a fresh initdb + migrations (~1500ms). `tests/setup.ts` also loads
  `backend/.env.test` (committed, placeholder values only), applies any pending
  migrations via node-pg-migrate (using the pg-client adapter in
  `tests/helpers/pglite-client.ts`) and seeds the permissions table before each
  test file runs. Both steps are idempotent, so a stale or missing snapshot is
  self-healing. Each test file gets its own fork (and therefore its own PGlite
  instance).
- Shared fixtures live in `backend/tests/helpers/fixtures.ts`: `resetDatabase()`
  truncates all tables except `permissions` (seeded by `tests/setup.ts`), and
  the `create*` factories insert users, organizations, calendars, roles, tokens and
  login methods. Integration tests reset the database in `beforeEach` and build the
  data each test needs, so tests are independent and a broken seed fails the test.

### Frontend Unit/Component (Vitest)

- Tests live next to sources as `*.test.ts` or `*.test.tsx`.
- Uses jsdom environment with `@testing-library/react`.
- Run: `npm run test -w frontend` (or `npm run test:unit -w frontend`)
- Setup file: `frontend/src/test/setup.ts` (imports `@testing-library/jest-dom`)
- Test helpers in `frontend/src/test/`: `api-mock.ts` stubs global fetch with
  route-based JSON responses (`mockApi().on(method, path, response, status)`,
  `callCount`, `lastBody`) and `test-utils.tsx` provides `createTestStore()` and
  `renderWithProviders(ui, { store, route, strict })` (Provider + MantineProvider +
  BrowserRouter, optionally wrapped in `React.StrictMode`).

### Frontend E2E (Playwright)

- Tests live in `frontend/e2e/`.
- Config: `frontend/playwright.config.ts` (3 browsers: chromium, firefox, webkit).
- Playwright starts its own frontend instance before tests: the production
  build in `frontend/dist/` served by `vite preview` on port 4173 (so it never
  clashes with a dev server on 5173). See `frontend/playwright.config.ts`
  (`webServer`). The build is deliberately not part of the Playwright command:
  always build the frontend before running Playwright tests with
  `npm run build -w frontend` (or use `npm run test:e2e -w frontend`, which
  builds first). Running `npx playwright test` directly without a prior build
  serves a stale or missing `dist/`.
  No backend is needed: every API call the pages make is mocked via
  `page.route` (see `e2e/helpers.ts`; `mockCommonApis` includes the auth
  provider list, and the specs that do not use it mock it in their own
  `beforeEach`). The frontend has no hardcoded provider fallback.
- Run: `npm run test:e2e -w frontend` (builds first)
- Install browsers first: `npm run playwright:install -w frontend`
- `e2e/screenshots.spec.ts` is excluded from the normal E2E run (`testIgnore`
  in `playwright.config.ts`) because it regenerates the committed promotional
  screenshots in `docs/public/screenshots/` on every run. Run it only when the
  UI changes: `npm run test:e2e:screenshots -w frontend` (chromium only).

#### E2E test requirements

Every E2E test must complete within 20 seconds (enforced by `timeout: 20_000`
in `playwright.config.ts`). Do not increase this timeout; if a test is slow,
optimize the test or the mock setup instead. Assertion timeouts are 5 seconds
(`expect.timeout`).

Every page and feature must have Playwright E2E tests that cover three aspects:

1. **Data display**: Open the page and verify that data from the API is rendered
   correctly (names, descriptions, dates, badges, empty states, etc.).
2. **Permission levels**: Verify that users with different permission levels see
   the correct UI. Admin users and users with the relevant write permission must
   see edit/add/delete buttons. Regular users (no permissions) must see the data
   in read-only mode without those buttons. Users with only a specific permission
   (e.g. `site-management:write` but not `room-management:write`) must see only
   the controls their permissions allow.
3. **Edit/mutation calls**: When a user edits data and saves, intercept the
   outgoing request and verify it calls the correct backend endpoint with the
   correct HTTP method and request body.

Shared helpers live in `frontend/e2e/helpers.ts`:

- `mockCommonApis(page, user, orgs)` sets up auth token, current user,
  organizations, auth providers, notifications, and occurrences mocks.
- `mockOrgApis(page, orgId, options)` mocks all organization-scoped endpoints
  (sites, rooms, teams, work roles, certifications, org users).
- `mockMyWorkRolesAndCerts(page, orgId, options)` mocks self-service endpoints.
- `interceptMutation(page, urlPattern, method, response)` captures mutation
  requests so tests can assert the URL, method, and body.
- `adminUser()`, `regularUser()`, `userWithPermissions(perms)` are factory
  functions for test users with different permission levels.

Group E2E tests by page or feature area, for example `home.spec.ts`,
`organization.spec.ts`, `permissions.spec.ts`. Use `test.describe` blocks for
sub-groups (data display, permission levels, editing, navigation). When adding
a new page, create a corresponding spec file and add it to the test suite.
Every new page must have tests for all three aspects above before the work is
considered complete.

Common E2E pitfalls to avoid:

- **Strict mode violations**: Text like the user name, organization name, or
  entity names often appears in both the NavBar and the page content. Use
  `.first()`, `.nth(1)`, or more specific locators (e.g.
  `getByRole('heading', { name: '...' })`) to disambiguate.
- **interceptMutation + same-URL GET conflict**: When a PATCH mutation and a
  GET request share the same URL (e.g. `/users/@me` or
  `/organizations/:id/sites/:siteId`), `route.continue()` in `interceptMutation`
  does not fall through to earlier `page.route` handlers reliably. Instead,
  register a single `page.route` that handles both methods.
- **Hidden text in comboboxes**: Text inside a closed Mantine `Select` or
  `MultiSelect` (the selected value) is considered "hidden" by Playwright.
  Use `getByRole('combobox', { name: '...' }).toHaveValue('...')` instead of
  `getByText('...')`.
- **Predicate-based route mocks**: Prefer `page.route(url => url.pathname ===
  '...' && url.searchParams.has('page'), ...)` over glob patterns like
  `**/api/v1/.../sites?*` for list endpoints, because globs can accidentally
  intercept single-entity requests (e.g. `/sites/site-1`).

### Flaky tests

Whenever a test is observed to be flaky (it fails intermittently and passes on
a re-run, in any suite: backend, frontend unit, or E2E), make it robust in the
same change, even when the flake is unrelated to the feature currently being
worked on. Fix the root cause rather than masking it: wait for the specific
condition instead of sleeping, use deterministic locators and mocks, avoid
depending on ordering or timing, and reduce parallelism or split the test when
a shared resource is the bottleneck. Do not raise timeouts to hide flakes
(the E2E per-test timeout of 20 seconds must not be increased), and do not add
`test.retry`-style masking in local runs; retries in CI may hide, not fix, the
problem.

## Environment Variables

See `.env.sample` for all variables. Sample env files set the standard
configuration (server, logging, databases, URLs, job tuning) but keep
optional-feature credentials (OAuth providers, VAPID push keys) commented out
with the expected format in the comment, so a fresh copy disables those
features. (`backend/.env.test` is the exception: it is committed on purpose
and uses placeholder values, since the test suite needs no real credentials.)
Key ones:

- `DATABASE_URL` - PostgreSQL connection string (development/production only; the
  test suite uses PGlite and does not need it)
- `AUTO_MIGRATE` - `true` by default: pending database migrations are applied
  automatically when the backend starts (`backend/src/migrations.ts`); set to
  `false` to run them manually with `npm run migrate -w backend`
- `REDIS_URL` - Redis connection string
- `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` - Discord OAuth credentials
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` - Google OAuth credentials
- `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` - Microsoft OAuth credentials
- `BASE_URL` - Public URL of the backend (used for OAuth redirect)
- `APP_URL` - Public URL of the web app (used for links inside notification emails; also the default CORS origin)
- `SECURITY_CONTACT` - Security contact published in `/.well-known/security.txt` (generated at container start in the Docker image)
- `MULTI_ORG` - Set to `true` to enable multi-organization mode (default: single-org mode, which hides the organization selector and organization name badges in the UI)
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` - Web push (VAPID) keys, generate once with `npx web-push generate-vapid-keys`; empty keys disable push delivery. Production must be served over HTTPS, and iOS requires the installed PWA (iOS 16.4+)
- `MAIL_PROVIDER` / `MAIL_FROM` - Email delivery backend (`resend` | `mailgun` | `usesend` | `smtp`) and sender address; unset `MAIL_PROVIDER` disables email delivery. Per-provider credentials: `RESEND_API_KEY`; `MAILGUN_API_KEY` / `MAILGUN_DOMAIN` / `MAILGUN_REGION`; `USESEND_API_KEY` / `USESEND_BASE_URL` (self-hosted useSend); `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` (needs the optional `nodemailer` dependency)
- `PORT` / `HOST` - Server bind address (default: 3000 / 0.0.0.0)
- `NODE_ENV` - Environment (development / production / test)
- `LOG_ENABLED` - Set to `false` to disable all logging (default: `true`)
- `LOG_LEVEL` - Pino log level (default: `info`)

## Commit Messages

- Follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) from the
  first release onwards: `type(scope): subject`.
- The subject is imperative, lowercase, without a trailing period, e.g.
  `feat(backend): add occurrence rescheduling`.
- Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`,
  `ci`, `chore`, `revert`. The scope is optional and free-form (`backend`, `frontend`,
  `docs`, ...).
- Mark breaking changes with `!` after the type/scope (e.g. `feat!:`) or a
  `BREAKING CHANGE:` footer.
- No enforcement tooling (commitlint, hooks) yet; the convention is followed by habit.
  Commit messages feed the release notes, see [RELEASE.md](RELEASE.md).

## Rules and Constraints

- Always run `npm run check:fix` and `npm run test` before finishing work.
- Documentation placement: the files under `docs/` build the published self-hosting
  documentation site (VitePress, deployed to GitHub Pages), so they must only contain
  self-hosting/production content (env vars for a deployed instance, Docker deployment,
  OAuth redirect URIs, etc.). Local development guides (e.g. the bundled Garage compose
  service) belong in `README.md` or a document linked from it, not in `docs/`. Config
  comments in `.env.sample` are fine for local development setup notes.
- When you add a feature that persists data, update `backend/scripts/seed-data.ts` (run with
  `npm run seed:data -w backend`) so the generated test data covers the new feature. The script
  generates semi-realistic test data for both organizations, mock users, roles, teams (with leaders, work role and event series assignments), calendars,
  event series (previous/current/next month), materialized occurrences (with
  cancel/reschedule flags), work role slots with assignments and comments.
  It must keep refusing to run unless the database has exactly one user and one
  organization (the state after the first login). The core seeding logic is exported as
  `seedTestData(tx)` so `backend/tests/seed-data.test.ts` can run it against PGlite and assert
  the row counts.
- Never change the database schema directly. Always create a migration.
- Never rename or renumber existing migration files.
- Do not introduce new dependencies without good reason. The project uses specific
  modern versions of all libraries. Mantine extensions (official `@mantine/*`
  packages) and community extensions are acceptable when they provide clear value.
- When adding a new dependency, check that the version used is the latest one with
  `npm view <package-name> version`.
- Do not use `any` types. If a type is truly unknown, use `unknown` and narrow it.
- Backend imports must use `.js` extensions (NodeNext module resolution).
- The frontend uses `.js` extensions in imports too (for consistency with the backend).
- Do not use `logger.silly()`; pino uses `logger.trace()` for the most verbose level.
- Most endpoints must require filtering by organization ID (a required `organizationId` query
  parameter or path segment, validated by the Zod schema so a missing value returns 400). Only
  leave the organization filter out when the endpoint is used on the Home page or another page
  that displays cross-organization data (for example the occurrence and notification lists shown
  on the Home page). The frontend must pass the active organization's ID from every other view.
