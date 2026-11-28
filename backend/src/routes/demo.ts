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
    app.post('/api/v1/demo/enter', demoEnterHandler);
  }
}
