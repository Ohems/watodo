// CLI wrapper for `npm run seed:data`. Generates semi-realistic test data into
// the DATABASE_URL database for development and manual testing.
//
// The script only runs on a fresh database: it refuses to seed unless there is
// exactly one user and one organization, because those are created by the
// first login (see handleNewLogin in src/services/auth-service.ts).
//
// The core seeding logic lives in src/seed-data.ts (exported as seedTestData) so
// it is part of the production build and can also be used by the demo mode
// (DEMO_MODE=true, see src/services/demo-service.ts).

import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { db, disconnectDatabase } from '../src/database.js';
import { createLogger } from '../src/logger.js';
import { countRows, seedTestData } from '../src/seed-data.js';
import { seedPermissions } from '../src/services/permission-service.js';

const logger = createLogger('seed-data');

async function main(): Promise<void> {
  await seedPermissions();

  const userCount = await countRows(db, 'users');
  const organizationCount = await countRows(db, 'organizations');
  if (userCount !== 1 || organizationCount !== 1) {
    logger.error(
      `Expected exactly 1 user and 1 organization (created by the first login), found ${userCount} user(s) and ${organizationCount} organization(s).`,
    );
    logger.error('This script only runs on a fresh database. Refusing to seed test data.');
    await disconnectDatabase();
    process.exit(1);
  }

  try {
    await db.transaction().execute(seedTestData);
  } finally {
    await disconnectDatabase();
  }
}

// Only run main() when this file is executed directly (npm run seed:data).
// tests/seed-data.test.ts imports seedTestData from src/seed-data.js and must
// not trigger main(), which would call process.exit() and kill the test worker.
const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (isDirectRun) {
  main().catch(error => {
    logger.fatal({ error }, 'Failed to seed test data');
    process.exit(1);
  });
}
