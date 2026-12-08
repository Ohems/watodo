import type { PGlite } from '@electric-sql/pglite';
import { Kysely, PGliteDialect, PostgresDialect } from 'kysely';
import pg from 'pg';
import { config } from './config.js';
import type { Database } from './db/types.js';
import { createLogger } from './logger.js';
import { getPgliteTemplate } from './pglite-template.js';

const logger = createLogger('database');

const { Pool } = pg;

let db: Kysely<Database>;

/**
 * The raw PGlite instance, only set in test mode. Exported so the test setup
 * can pass it to the migration runner (node-pg-migrate expects a pg client).
 */
export let pglite: PGlite | undefined;

/**
 * Performance options for PGlite instances (tests and demo mode). Durability
 * is irrelevant for ephemeral in-process databases:
 * - relaxedDurability: PGlite does not wait for storage flushes after each query.
 * - postgresqlconf: non-durable PostgreSQL settings that speed up writes.
 *   fsync is already off via the default -F start param; these additional
 *   settings skip WAL flushes on commit, reduce WAL volume, and disable
 *   background autovacuum.
 */
const pglitePerfOptions = {
  relaxedDurability: true,
  postgresqlconf: [
    'synchronous_commit = off',
    'full_page_writes = off',
    'wal_level = minimal',
    'autovacuum = off',
    'checkpoint_timeout = 1h',
    'max_wal_size = 256MB',
  ],
};

if (config.nodeEnv === 'test' || config.demoMode) {
  // PGlite: in-process WebAssembly Postgres. Used by the test suite (no Docker
  // container needed) and by demo mode (DEMO_MODE=true, no external database).
  // The dynamic import keeps the heavy WASM module out of the module graph in
  // normal production mode; it is only loaded when this module is evaluated in
  // test or demo mode.
  const { PGlite: PGliteClass } = await import('@electric-sql/pglite');

  if (config.nodeEnv === 'test') {
    // Load the pre-built snapshot (migrations + permissions already applied) when
    // available. The snapshot is built once per test run by tests/global-setup.ts
    // (Vitest globalSetup) and passed to this worker via provide()/inject() as a
    // Uint8Array (stored by tests/setup.ts in pglite-template.ts before this
    // module is imported). Loading it takes ~350ms instead of ~1500ms for a
    // fresh initdb + migrations. The migration runner in tests/setup.ts applies
    // any new migrations on top, so a stale snapshot is self-healing.
    const template = getPgliteTemplate();

    if (template) {
      pglite = new PGliteClass({
        ...pglitePerfOptions,
        loadDataDir: new File([template], 'pglite-template.tar.gz', { type: 'application/gzip' }),
      });
      logger.info('Test database loaded from provided snapshot (PGlite)');
    } else {
      pglite = new PGliteClass(pglitePerfOptions);
      logger.info('Test database initialized (PGlite, no snapshot provided)');
    }
  } else {
    // Demo mode: start with a fresh PGlite instance. The demo service
    // (services/demo-service.ts) runs migrations, seeds permissions and test
    // data on it, then takes a golden snapshot for periodic resets.
    pglite = new PGliteClass(pglitePerfOptions);
    logger.info('Demo database initialized (PGlite)');
  }

  db = new Kysely<Database>({
    dialect: new PGliteDialect({ pglite }),
  });
} else {
  db = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new Pool({
        connectionString: config.databaseUrl,
        max: 10,
      }),
    }),
  });
}

/**
 * Replaces the PGlite-backed database with a fresh instance loaded from the
 * given snapshot (demo mode only). Because `db` and `pglite` are exported as
 * live bindings, every module that imported them picks up the new instance on
 * its next query. The old PGlite instance is closed.
 * @param snapshot - A gzip tarball produced by PGlite's dumpDataDir('gzip').
 */
export async function reloadPgliteFromSnapshot(snapshot: Uint8Array<ArrayBuffer>): Promise<void> {
  if (!pglite) {
    throw new Error('reloadPgliteFromSnapshot requires a PGlite-backed database');
  }
  const { PGlite: PGliteClass } = await import('@electric-sql/pglite');
  const old = pglite;
  pglite = new PGliteClass({
    ...pglitePerfOptions,
    loadDataDir: new File([snapshot], 'demo-snapshot.tar.gz', { type: 'application/gzip' }),
  });
  db = new Kysely<Database>({
    dialect: new PGliteDialect({ pglite }),
  });
  await old.close();
  logger.info('Demo database reset from golden snapshot (PGlite)');
}

/**
 * Replaces the PGlite-backed database with a brand-new empty instance (demo
 * mode only). Used when the golden snapshot is stale and the demo data must be
 * re-seeded with current dates. Like reloadPgliteFromSnapshot, the exported
 * `db`/`pglite` live bindings are reassigned so every module picks up the new
 * instance; the old PGlite instance is closed.
 */
export async function recreatePgliteFresh(): Promise<void> {
  if (!pglite) {
    throw new Error('recreatePgliteFresh requires a PGlite-backed database');
  }
  const { PGlite: PGliteClass } = await import('@electric-sql/pglite');
  const old = pglite;
  pglite = new PGliteClass(pglitePerfOptions);
  db = new Kysely<Database>({
    dialect: new PGliteDialect({ pglite }),
  });
  await old.close();
  logger.info('Demo database recreated as fresh empty PGlite instance');
}

export { db };

export async function connectDatabase(): Promise<void> {
  try {
    await db.selectFrom('users').select('id').limit(1).execute();
    logger.info('Database connected');
  } catch (error) {
    logger.error({ error }, 'Failed to connect to database');
    throw error;
  }
}

export async function disconnectDatabase(): Promise<void> {
  await db.destroy();
  logger.info('Database disconnected');
}
