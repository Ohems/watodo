import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  type FeedAuthenticatedRequest,
  getPersonalCalendarFeedHandler,
  getPublicCalendarFeedHandler,
} from '../controllers/calendar-feed-controller.js';
import { findUserByFeedToken } from '../services/calendar-feed-service.js';

/**
 * Authenticates a calendar feed request via the `token` query parameter
 * (calendar clients cannot send headers). The token is the user's dedicated
 * calendar feed token, never logged.
 */
async function feedTokenAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const rawToken = (request.query as Record<string, unknown> | undefined)?.token;
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) {
    return reply.status(401).send({ error: 'Missing feed token!' });
  }
  const feedUser = await findUserByFeedToken(token);
  if (!feedUser) {
    return reply.status(403).send({ error: 'Invalid feed token!' });
  }
  (request as FeedAuthenticatedRequest).feedUser = feedUser;
}

export async function calendarFeedRoutes(app: FastifyInstance): Promise<void> {
  // Personal feed: dedicated per-user feed token in the query string, so the
  // URL can be subscribed to in Google Calendar and other calendar apps.
  app.get(
    '/api/v1/calendar-feed.ics',
    { preHandler: feedTokenAuth },
    getPersonalCalendarFeedHandler,
  );

  // Public feed: no auth, but strictly rate limited (per IP, since there is no
  // token to key on) and only exposes series marked public.
  app.get(
    '/api/v1/public-calendar-feed.ics',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    getPublicCalendarFeedHandler,
  );
}
