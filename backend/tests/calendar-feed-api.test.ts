import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { db } from '../src/database.js';
import {
  addUserToOrganization,
  createCalendar,
  createOrganization,
  createUser,
  resetDatabase,
} from './helpers/fixtures.js';

// Integration tests for the iCalendar feed endpoints: the personal feed
// (authenticated by the dedicated per-user feed token in the query string,
// scoped by the `scope` parameter) and the public organization feed (no
// auth, strictly rate limited, only `is_public` series), plus the feed token
// rotation endpoint. Every test resets the database (beforeEach) and builds
// its own fixture, so tests are independent and a broken seed fails the test.

const RANGE_START = '2026-10-01T00:00:00.000Z';
const RANGE_END = '2026-11-01T00:00:00.000Z';

interface FeedSeed {
  organizationId: string;
  calendarId: string;
  userId: string;
  token: string;
  feedToken: string;
  assignedSeriesId: number;
  otherSeriesId: number;
  publicSeriesId: number;
  privateSeriesId: number;
}

async function createFeedFixture(): Promise<FeedSeed> {
  const organizationId = await createOrganization(`Feed Org ${randomUUID()}`, {
    defaultTimezone: 'UTC',
  });
  const calendarId = await createCalendar(organizationId, 'Main Calendar');
  const user = await createUser('Feed User');
  await addUserToOrganization(user.id, organizationId);
  const feedToken = randomUUID();
  await db
    .updateTable('users')
    .set({ calendar_feed_token: feedToken })
    .where('id', '=', user.id)
    .execute();

  const insertSeries = async (
    title: string,
    options: { isPublic?: boolean; start?: string } = {},
  ): Promise<number> => {
    const series = await db
      .insertInto('event_series')
      .values({
        title,
        calendar_id: calendarId,
        start: new Date(options.start ?? '2026-10-21T10:00:00.000Z'),
        duration_minutes: 60,
        timezone: 'UTC',
        is_visible: true,
        is_public: options.isPublic ?? false,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return series.id;
  };

  const assignedSeriesId = await insertSeries('Assigned Event');
  const otherSeriesId = await insertSeries('Other Event', { start: '2026-10-22T10:00:00.000Z' });
  const publicSeriesId = await insertSeries('Public Event', {
    isPublic: true,
    start: '2026-10-23T10:00:00.000Z',
  });
  const privateSeriesId = await insertSeries('Private Event', {
    start: '2026-10-24T10:00:00.000Z',
  });

  // A parent work role slot on the assigned series with the user assigned to
  // it, plus an unfilled critical slot, so the feed description shows the
  // staffing situation.
  const slot = await db
    .insertInto('event_work_roles')
    .values({
      event_series_id: assignedSeriesId,
      title: 'Setup',
      is_critical: false,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await db
    .insertInto('event_work_role_assignments')
    .values({ event_work_role_id: slot.id, user_id: user.id })
    .execute();
  await db
    .insertInto('event_work_roles')
    .values({
      event_series_id: assignedSeriesId,
      title: 'Cleanup',
      is_critical: true,
    })
    .execute();

  return {
    organizationId,
    calendarId,
    userId: user.id,
    token: user.token,
    feedToken,
    assignedSeriesId,
    otherSeriesId,
    publicSeriesId,
    privateSeriesId,
  };
}

function feedUrl(feedToken: string, extra = ''): string {
  return `/api/v1/calendar-feed.ics?token=${feedToken}&start=${RANGE_START}&end=${RANGE_END}${extra}`;
}

/** Unfolds RFC 5545 continuation lines so assertions can match whole property values. */
function unfoldIcs(body: string): string {
  return body.replace(/\r\n[ \t]/g, '');
}

function publicFeedUrl(organizationId: string, extra = ''): string {
  return `/api/v1/public-calendar-feed.ics?organizationId=${organizationId}&start=${RANGE_START}&end=${RANGE_END}${extra}`;
}

describe('Calendar feed API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  describe('GET /api/v1/calendar-feed.ics', () => {
    it('returns 401 without a token and 403 with an invalid token', async () => {
      await createFeedFixture();
      const missing = await app.inject({
        method: 'GET',
        url: `/api/v1/calendar-feed.ics?start=${RANGE_START}&end=${RANGE_END}`,
      });
      expect(missing.statusCode).toBe(401);
      const invalid = await app.inject({
        method: 'GET',
        url: feedUrl('not-a-real-token'),
      });
      expect(invalid.statusCode).toBe(403);
    });

    it('returns 400 for an invalid scope', async () => {
      const seed = await createFeedFixture();
      const response = await app.inject({
        method: 'GET',
        url: feedUrl(seed.feedToken, '&scope=everything'),
      });
      expect(response.statusCode).toBe(400);
    });

    it('serves a valid ICS document with the involved occurrences by default', async () => {
      const seed = await createFeedFixture();
      const response = await app.inject({ method: 'GET', url: feedUrl(seed.feedToken) });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/calendar');
      const body = response.body;
      expect(body).toContain('BEGIN:VCALENDAR');
      expect(body).toContain('VERSION:2.0');
      expect(body).toContain('END:VCALENDAR');
      // The user is assigned to "Assigned Event" only, so the default
      // `involved` scope includes it but not "Other Event".
      expect(body).toContain('SUMMARY:Assigned Event');
      expect(body).not.toContain('SUMMARY:Other Event');
      expect(body).toContain('BEGIN:VEVENT');
      expect(body).toContain('UID:series-');
      expect(body).toContain('DTSTART:20261021T100000Z');
      expect(body).toContain('DTEND:20261021T110000Z');
    });

    it('enriches the description with work slots and assignees', async () => {
      const seed = await createFeedFixture();
      const response = await app.inject({ method: 'GET', url: feedUrl(seed.feedToken) });
      const body = unfoldIcs(response.body);
      expect(body).toContain('DESCRIPTION:');
      expect(body).toContain('Work slots:');
      expect(body).toContain('- Setup: Feed User');
      expect(body).toContain('- Cleanup (critical): unfilled');
    });

    it('supports the all, mine and team scope parameters', async () => {
      const seed = await createFeedFixture();
      const all = await app.inject({ method: 'GET', url: feedUrl(seed.feedToken, '&scope=all') });
      expect(all.statusCode).toBe(200);
      expect(all.body).toContain('SUMMARY:Assigned Event');
      expect(all.body).toContain('SUMMARY:Other Event');

      const mine = await app.inject({ method: 'GET', url: feedUrl(seed.feedToken, '&scope=mine') });
      expect(mine.body).toContain('SUMMARY:Assigned Event');
      expect(mine.body).not.toContain('SUMMARY:Other Event');

      const team = await app.inject({ method: 'GET', url: feedUrl(seed.feedToken, '&scope=team') });
      expect(team.statusCode).toBe(200);
      expect(team.body).not.toContain('SUMMARY:Assigned Event');
    });

    it('omits cancelled occurrences so subscribers drop them', async () => {
      const seed = await createFeedFixture();
      // Cancel the single occurrence of the assigned series.
      await db
        .insertInto('event_occurrences')
        .values({
          event_series_id: seed.assignedSeriesId,
          occurrence_start: new Date('2026-10-21T10:00:00.000Z'),
          is_cancelled: true,
        })
        .execute();
      const response = await app.inject({ method: 'GET', url: feedUrl(seed.feedToken) });
      expect(response.statusCode).toBe(200);
      // Cancelled occurrences are excluded from the feed, so calendar apps
      // remove the event from the subscribed calendar.
      expect(response.body).not.toContain('SUMMARY:Assigned Event');
    });
  });

  describe('GET /api/v1/public-calendar-feed.ics', () => {
    it('returns 400 without a valid organizationId', async () => {
      const missing = await app.inject({ method: 'GET', url: '/api/v1/public-calendar-feed.ics' });
      expect(missing.statusCode).toBe(400);
      const invalid = await app.inject({
        method: 'GET',
        url: '/api/v1/public-calendar-feed.ics?organizationId=not-a-uuid',
      });
      expect(invalid.statusCode).toBe(400);
    });

    it('serves only public series of the organization without authentication', async () => {
      const seed = await createFeedFixture();
      const response = await app.inject({
        method: 'GET',
        url: publicFeedUrl(seed.organizationId),
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/calendar');
      expect(response.body).toContain('SUMMARY:Public Event');
      expect(response.body).not.toContain('SUMMARY:Assigned Event');
      expect(response.body).not.toContain('SUMMARY:Private Event');
    });

    it('restricts the feed to the given series IDs', async () => {
      const seed = await createFeedFixture();
      // Make the assigned series public too, then select only the other one.
      await db
        .updateTable('event_series')
        .set({ is_public: true })
        .where('id', '=', seed.assignedSeriesId)
        .execute();
      const response = await app.inject({
        method: 'GET',
        url: publicFeedUrl(seed.organizationId, `&seriesId=${seed.publicSeriesId}`),
      });
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain('SUMMARY:Public Event');
      expect(response.body).not.toContain('SUMMARY:Assigned Event');
    });

    it('rejects a seriesId parameter without any valid ID', async () => {
      const seed = await createFeedFixture();
      const response = await app.inject({
        method: 'GET',
        url: publicFeedUrl(seed.organizationId, '&seriesId=abc'),
      });
      expect(response.statusCode).toBe(400);
    });

    it('is strictly rate limited', async () => {
      const seed = await createFeedFixture();
      let lastStatus = 0;
      // The route allows 20 requests per minute; the 21st must be rejected.
      for (let i = 0; i < 21; i++) {
        const response = await app.inject({
          method: 'GET',
          url: publicFeedUrl(seed.organizationId),
        });
        lastStatus = response.statusCode;
      }
      expect(lastStatus).toBe(429);
    });
  });

  describe('Calendar feed token endpoints', () => {
    it('generates a token on first read instead of returning null, and requires auth', async () => {
      const user = await createUser('Token User');
      const unauthenticated = await app.inject({
        method: 'GET',
        url: '/api/v1/users/@me/calendar-feed-token',
      });
      expect(unauthenticated.statusCode).toBe(401);
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/users/@me/calendar-feed-token',
        headers: { 'x-token': user.token },
      });
      expect(response.statusCode).toBe(200);
      const { calendarFeedToken } = response.json();
      expect(typeof calendarFeedToken).toBe('string');
      expect(calendarFeedToken.length).toBeGreaterThanOrEqual(32);
      // A second read returns the same token, and it works on the feed.
      const again = await app.inject({
        method: 'GET',
        url: '/api/v1/users/@me/calendar-feed-token',
        headers: { 'x-token': user.token },
      });
      expect(again.json()).toEqual({ calendarFeedToken });
      const feed = await app.inject({ method: 'GET', url: feedUrl(calendarFeedToken) });
      expect(feed.statusCode).toBe(200);
    });

    it('rotates the token and invalidates the old one', async () => {
      const seed = await createFeedFixture();
      const rotate = await app.inject({
        method: 'POST',
        url: '/api/v1/users/@me/calendar-feed-token/rotate',
        headers: { 'x-token': seed.token },
      });
      expect(rotate.statusCode).toBe(200);
      const { calendarFeedToken } = rotate.json();
      expect(typeof calendarFeedToken).toBe('string');
      expect(calendarFeedToken.length).toBeGreaterThanOrEqual(32);
      expect(calendarFeedToken).not.toBe(seed.feedToken);

      // The old token no longer works, the new one does.
      const oldFeed = await app.inject({ method: 'GET', url: feedUrl(seed.feedToken) });
      expect(oldFeed.statusCode).toBe(403);
      const newFeed = await app.inject({ method: 'GET', url: feedUrl(calendarFeedToken) });
      expect(newFeed.statusCode).toBe(200);

      // The token is persisted and returned by the GET endpoint.
      const current = await app.inject({
        method: 'GET',
        url: '/api/v1/users/@me/calendar-feed-token',
        headers: { 'x-token': seed.token },
      });
      expect(current.json()).toEqual({ calendarFeedToken });
    });
  });
});
