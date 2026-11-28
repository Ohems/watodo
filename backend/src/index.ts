import { buildApp } from './app.js';
import { config } from './config.js';
import { connectDatabase, disconnectDatabase } from './database.js';
import { startCriticalSlotAlertJob } from './jobs/critical-slot-alerts.js';
import { logger } from './logger.js';
import { runMigrations } from './migrations.js';
import { connectRedis, disconnectRedis } from './redis.js';
import { initDemoDatabase, startDemoResetTimer } from './services/demo-service.js';

async function main(): Promise<void> {
  if (config.demoMode) {
    logger.info('Starting Watodo backend in DEMO mode (PGlite, seeded test data)');
  } else {
    logger.info(`Starting Watodo backend in ${config.nodeEnv} mode`);
  }

  if (config.demoMode) {
    // Demo mode: the database module already created a PGlite instance; here
    // we run migrations, seed permissions + test data and take a golden
    // snapshot for periodic resets. No PostgreSQL, no Redis.
    await initDemoDatabase();
  } else {
    await connectDatabase();

    if (config.autoMigrate) {
      await runMigrations();
    }

    try {
      await connectRedis();
    } catch (error) {
      logger.warn({ error }, 'Redis connection failed, continuing without Redis');
    }
  }

  const app = await buildApp();

  await app.listen({
    port: config.port,
    host: config.host,
  });

  logger.info(`Server listening on http://${config.host}:${config.port}`);
  logger.info(`API documentation available at http://${config.host}:${config.port}/docs`);

  // Scheduled jobs (not started in tests, which build the app directly).
  let alertJob: NodeJS.Timeout | undefined;
  let demoResetTimer: NodeJS.Timeout | undefined;
  if (config.nodeEnv !== 'test') {
    if (config.demoMode) {
      demoResetTimer = startDemoResetTimer();
    } else {
      alertJob = startCriticalSlotAlertJob();
    }
  }

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    if (alertJob) clearInterval(alertJob);
    if (demoResetTimer) clearInterval(demoResetTimer);
    await app.close();
    await disconnectDatabase();
    if (!config.demoMode) {
      await disconnectRedis();
    }
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('unhandledRejection', error => {
    logger.error({ error }, 'Unhandled rejection');
    process.exit(1);
  });
}

main().catch(error => {
  // Log the message and stack explicitly: some thrown values (e.g. from
  // node-pg-migrate) do not serialize as pino error objects and would show
  // as an empty error: {}.
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  logger.fatal({ err: error, message, stack }, 'Failed to start server');
  process.exit(1);
});
