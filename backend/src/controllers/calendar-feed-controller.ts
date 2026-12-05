import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  personalCalendarFeedQuerySchema,
  publicCalendarFeedQuerySchema,
} from '../schemas/calendar-feed.js';
import {
  buildPersonalCalendarFeed,
  buildPublicCalendarFeed,
  type FeedUser,
} from '../services/calendar-feed-service.js';

/** Request after the feed-token preHandler attached the resolved user. */
export interface FeedAuthenticatedRequest extends FastifyRequest {
  feedUser?: FeedUser;
}

function sendCalendar(reply: FastifyReply, ics: string): FastifyReply {
  return reply
    .header('Content-Type', 'text/calendar; charset=utf-8')
    .header('Content-Disposition', 'inline; filename="watodo-calendar.ics"')
    .send(ics);
}

/**
 * Serves the personal iCalendar feed (scope `involved` by default). The
 * preHandler has already resolved the feed token from the query string.
 */
export async function getPersonalCalendarFeedHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const feedUser = (request as FeedAuthenticatedRequest).feedUser;
  if (!feedUser) {
    return reply.status(401).send({ error: 'Not authenticated!' });
  }
  const query = personalCalendarFeedQuerySchema.parse(request.query ?? {});
  const ics = await buildPersonalCalendarFeed(feedUser.id, query);
  sendCalendar(reply, ics);
}

/**
 * Serves the public iCalendar feed of an organization (no auth, strict rate
 * limit configured on the route). Only `is_public` series are included.
 */
export async function getPublicCalendarFeedHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const query = publicCalendarFeedQuerySchema.parse(request.query ?? {});
  const ics = await buildPublicCalendarFeed(query);
  sendCalendar(reply, ics);
}
