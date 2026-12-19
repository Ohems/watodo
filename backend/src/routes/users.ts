import type { FastifyInstance } from 'fastify';
import {
  deleteCurrentUserHandler,
  deleteUserHandler,
  getAuthAccountsHandler,
  getCalendarFeedTokenHandler,
  getCurrentUserHandler,
  getSessionsHandler,
  getUserHandler,
  getUserListHandler,
  getUsersHandler,
  revokeOtherSessionsHandler,
  revokeSessionHandler,
  rotateCalendarFeedTokenHandler,
  unlinkAuthAccountHandler,
  updateCurrentUserHandler,
  updateUserHandler,
} from '../controllers/user-controller.js';
import { requirePermissions } from '../middleware/auth.js';
import { PERMISSIONS } from '../permissions.js';

interface UserParams {
  Params: { userId: string };
}

interface AuthAccountParams {
  Params: { provider: string };
}

interface SessionParams {
  Params: { sessionId: string };
}

export async function userRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/users/@me', { preHandler: requirePermissions() }, getCurrentUserHandler);

  // Self-service account endpoints: any authenticated user manages their own
  // account, no user-management permission required.
  app.patch('/api/v1/users/@me', { preHandler: requirePermissions() }, updateCurrentUserHandler);

  app.delete('/api/v1/users/@me', { preHandler: requirePermissions() }, deleteCurrentUserHandler);

  app.get(
    '/api/v1/users/@me/auth-accounts',
    { preHandler: requirePermissions() },
    getAuthAccountsHandler,
  );

  // Personal iCalendar feed token: shown in the account settings so the feed
  // URL can be subscribed to in external calendar apps, and rotatable to
  // invalidate a leaked URL.
  app.get(
    '/api/v1/users/@me/calendar-feed-token',
    { preHandler: requirePermissions() },
    getCalendarFeedTokenHandler,
  );
  app.post(
    '/api/v1/users/@me/calendar-feed-token/rotate',
    { preHandler: requirePermissions() },
    rotateCalendarFeedTokenHandler,
  );

  app.delete<AuthAccountParams>(
    '/api/v1/users/@me/auth-accounts/:provider',
    { preHandler: requirePermissions() },
    unlinkAuthAccountHandler,
  );

  // Login sessions (devices): any authenticated user manages their own.
  app.get('/api/v1/users/@me/sessions', { preHandler: requirePermissions() }, getSessionsHandler);

  app.delete<SessionParams>(
    '/api/v1/users/@me/sessions/:sessionId',
    { preHandler: requirePermissions() },
    revokeSessionHandler,
  );

  app.post(
    '/api/v1/users/@me/sessions/revoke-all',
    { preHandler: requirePermissions() },
    revokeOtherSessionsHandler,
  );

  app.get('/api/v1/users/list', { preHandler: requirePermissions() }, getUserListHandler);

  app.get<UserParams>(
    '/api/v1/users/:userId',
    { preHandler: requirePermissions(PERMISSIONS.USER_MANAGEMENT_READ) },
    getUserHandler,
  );

  app.get(
    '/api/v1/users',
    { preHandler: requirePermissions(PERMISSIONS.USER_MANAGEMENT_READ) },
    getUsersHandler,
  );

  app.patch<UserParams>(
    '/api/v1/users/:userId',
    { preHandler: requirePermissions(PERMISSIONS.USER_MANAGEMENT_WRITE) },
    updateUserHandler,
  );

  app.delete<UserParams>(
    '/api/v1/users/:userId',
    { preHandler: requirePermissions(PERMISSIONS.USER_MANAGEMENT_WRITE) },
    deleteUserHandler,
  );
}
