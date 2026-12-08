import type { FastifyInstance } from 'fastify';
import { getInstanceConfigHandler } from '../controllers/instance-config-controller.js';

export async function instanceConfigRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/instance-config', getInstanceConfigHandler);
}
