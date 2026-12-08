import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import { config } from '../config.js';
import { db, pglite, recreatePgliteFresh, reloadPgliteFromSnapshot } from '../database.js';
import { createLogger } from '../logger.js';
import { PERMISSIONS } from '../permissions.js';
import { createPgliteClient } from '../pglite-client.js';
import { seedTestData } from '../seed-data.js';
import { seedPermissions } from './permission-service.js';

const logger = createLogger('demo-service');

// ESM has no __filename/__dirname; derive them from import.meta.url and use
// path.join so the migrations path is correct on every platform (this file
// lives in src/services/, migrations in backend/migrations/).
const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(__dirname, '..', '..', 'migrations');

/** Golden snapshot of the seeded demo database, taken at startup or after a rebuild. */
let goldenSnapshot: Uint8Array<ArrayBuffer> | undefined;

/** When the current golden snapshot was taken (epoch ms). */
let goldenSnapshotCreatedAt = 0;

/**
 * Runs migrations, seeds permissions, creates the anchor user + organization
 * (mimicking the first-login bootstrap), runs the full test dataset and takes
 * a new golden snapshot, all against the current PGlite instance. Shared by
 * initDemoDatabase and the stale-snapshot rebuild.
 */
async function seedCurrentPglite(): Promise<void> {
  if (!pglite) {
    throw new Error('Demo mode requires a PGlite-backed database');
  }
  await pglite.waitReady;

  const applied = await runner({
    dbClient: createPgliteClient(pglite),
    direction: 'up',
    dir: migrationsDir,
    migrationsTable: 'pgmigrations',
    noLock: true,
    log: message => logger.info(message),
  });
  logger.info(`Demo database: applied ${applied.length} migration(s)`);

  const seeded = await seedPermissions();
  logger.info(`Demo database: seeded ${seeded} permission(s)`);

  // Create the anchor user and organization, mimicking bootstrapFirstUser
  // from auth-service.ts, so seedTestData finds exactly 1 user and 1 org.
  await db.transaction().execute(async tx => {
    const user = await tx
      .insertInto('users')
      .values({ name: 'Demo Admin', email: 'demo@watodo.local' })
      .returningAll()
      .executeTakeFirstOrThrow();

    const organization = await tx
      .insertInto('organizations')
      .values({ name: 'Watodo Demo Organization' })
      .returningAll()
      .executeTakeFirstOrThrow();

    await tx
      .insertInto('user_organizations')
      .values({ user_id: user.id, organization_id: organization.id })
      .execute();

    const adminPermission = await tx
      .selectFrom('permissions')
      .select('id')
      .where('code', '=', PERMISSIONS.ADMIN)
      .executeTakeFirstOrThrow();

    const role = await tx
      .insertInto('roles')
      .values({ organization_id: organization.id, name: 'Admin' })
      .returningAll()
      .executeTakeFirstOrThrow();

    await tx
      .insertInto('role_permissions')
      .values({ role_id: role.id, permission_id: adminPermission.id })
      .execute();

    await tx.insertInto('user_roles').values({ user_id: user.id, role_id: role.id }).execute();

    await tx
      .insertInto('calendars')
      .values({ name: 'Default Calendar', organization_id: organization.id })
      .execute();

    logger.info(`Demo database: created anchor user ${user.id} with admin role`);
  });

  await db.transaction().execute(seedTestData);
  logger.info('Demo database: test data seeded');

  // Flush WAL to data files so the dump captures everything, then snapshot.
  await pglite.query('CHECKPOINT');
  const dump = await pglite.dumpDataDir('gzip');
  goldenSnapshot = new Uint8Array(await dump.arrayBuffer());
  goldenSnapshotCreatedAt = Date.now();
  logger.info('Demo database: golden snapshot taken');
}

/**
 * Initializes the demo database on startup: the database module already
 * created a fresh PGlite instance, so this just seeds it and takes the
 * golden snapshot.
 */
export async function initDemoDatabase(): Promise<void> {
  await seedCurrentPglite();
}

/**
 * Whether the golden snapshot is older than demoSnapshotMaxAgeHours. The seed
 * data is time-relative (events across the previous/current/next month), so
 * a stale snapshot would show outdated dates; in that case the database is
 * re-seeded from scratch instead of being reloaded.
 */
function isSnapshotStale(): boolean {
  if (!goldenSnapshot) return false;
  const maxAgeMs = config.demoSnapshotMaxAgeHours * 60 * 60 * 1000;
  return Date.now() - goldenSnapshotCreatedAt > maxAgeMs;
}

/**
 * Rebuilds the demo database from scratch with fresh seed data (current
 * dates): creates a new empty PGlite instance, runs migrations + seeding and
 * takes a new golden snapshot.
 */
async function rebuildDemoDatabase(): Promise<void> {
  logger.info('Demo database: golden snapshot is stale, re-seeding with current dates');
  await recreatePgliteFresh();
  await seedCurrentPglite();
}

/**
 * Starts the periodic reset timer. Every demoResetIntervalMinutes the
 * database is reset: if the golden snapshot is still fresh it is reloaded
 * directly (fast); if it is older than demoSnapshotMaxAgeHours the database
 * is re-seeded from scratch so the time-relative seed data stays current.
 * Either way, all changes made by demo visitors are discarded.
 * @returns The interval timer, so the caller can clear it on shutdown.
 */
export function startDemoResetTimer(): NodeJS.Timeout {
  const intervalMs = config.demoResetIntervalMinutes * 60 * 1000;
  const timer = setInterval(() => {
    if (!goldenSnapshot) {
      logger.warn('Demo reset skipped: no golden snapshot available');
      return;
    }
    const reset = isSnapshotStale()
      ? rebuildDemoDatabase()
      : reloadPgliteFromSnapshot(goldenSnapshot);
    reset.catch(error => {
      logger.error({ error }, 'Demo database reset failed');
    });
  }, intervalMs);
  logger.info(
    `Demo reset timer started (every ${config.demoResetIntervalMinutes} minutes, ` +
      `snapshot rebuilt when older than ${config.demoSnapshotMaxAgeHours}h)`,
  );
  return timer;
}

export interface DemoEnterResult {
  token: string;
  userId: string;
  userName: string;
}

/**
 * Issues a new access token for the demo anchor user (the one with the admin
 * role in the demo organization) and returns it. Called by the demo enter
 * endpoint when a visitor clicks "Enter demo mode" on the login page.
 */
export async function enterDemo(userAgent: string): Promise<DemoEnterResult> {
  // The anchor user is the first (and only real) user, with an admin role.
  const user = await db
    .selectFrom('users')
    .select(['id', 'name'])
    .orderBy('created_at', 'asc')
    .limit(1)
    .executeTakeFirstOrThrow();

  const accessToken = await db
    .insertInto('access_tokens')
    .values({
      user_id: user.id,
      token: randomUUID(),
      user_agent: userAgent,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  logger.info(`Demo session started for user ${user.id} (${user.name})`);
  return { token: accessToken.token, userId: user.id, userName: user.name };
}
