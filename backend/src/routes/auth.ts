import type { FastifyInstance } from 'fastify';
import {
  callback,
  linkHandler,
  login,
  logoutHandler,
  providersHandler,
} from '../controllers/auth-controller.js';
import { requirePermissions } from '../middleware/auth.js';

interface ProviderParams {
  Params: { provider: string };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/auth/providers', providersHandler);
  app.get('/api/v1/auth/:provider/login', login);
  app.get('/api/v1/auth/:provider/callback', callback);
  app.post<ProviderParams>(
    '/api/v1/auth/:provider/link',
    { preHandler: requirePermissions() },
    linkHandler,
  );
  // POST, not GET: logout is state-changing and must not be triggerable by a
  // cross-site top-level navigation (which sends SameSite=Lax cookies).
  app.post('/api/v1/auth/logout', logoutHandler);
}
