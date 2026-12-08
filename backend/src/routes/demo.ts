import type { FastifyInstance } from 'fastify';
import { demoEnterHandler, demoStatusHandler } from '../controllers/demo-controller.js';

/**
 * Demo mode routes. The status endpoint is always registered (it reports
 * whether demo mode is active); the enter endpoint is only registered when
 * DEMO_MODE=true, so it returns 404 on normal instances.
 */
export async function demoRoutes(app: FastifyInstance, demoMode: boolean): Promise<void> {
  app.get('/api/v1/demo/status', demoStatusHandler);
  if (demoMode) {
    // Stricter rate limit on demo entry: it creates a DB session, so cap it
    // well below the global limit to slow down automated abuse.
    app.post(
      '/api/v1/demo/enter',
      { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
      demoEnterHandler,
    );
  }
}
