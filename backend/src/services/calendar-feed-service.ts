import { randomBytes } from 'node:crypto';
import { db } from '../database.js';
import { createLogger } from '../logger.js';
import type { EventOccurrenceResponse } from './event-service.js';
import { getOccurrences } from './event-service.js';

const logger = createLogger('calendar-feed-service');

/** Default personal-feed window: 6 months back, 12 months ahead. */
const DEFAULT_PAST_MS = 182 * 24 * 60 * 60 * 1000;
const DEFAULT_FUTURE_MS = 365 * 24 * 60 * 60 * 1000;

/** Stable product identifier used in the ICS PRODID and UID domain. */
const PRODID = '-//Watodo//Calendar Feed//EN';
const UID_DOMAIN = 'watodo';

export interface FeedUser {
  id: string;
  name: string;
}

/** Resolves the user owning the given calendar feed token, or null. */
export async function findUserByFeedToken(token: string): Promise<FeedUser | null> {
  const row = await db
    .selectFrom('users')
    .select(['id', 'name'])
    .where('calendar_feed_token', '=', token)
    .executeTakeFirst();
  return row ?? null;
}

/**
 * Returns the user's current feed token, generating and storing a new one on
 * first call so the endpoint never returns null. The conditional update
 * guards against a concurrent first call: the loser re-reads the winner's
 * token.
 */
export async function getOrCreateCalendarFeedToken(userId: string): Promise<string> {
  const row = await db
    .selectFrom('users')
    .select('calendar_feed_token')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  if (row.calendar_feed_token) return row.calendar_feed_token;
  const token = randomBytes(32).toString('hex');
  const result = await db
    .updateTable('users')
    .set({ calendar_feed_token: token, updated_at: new Date() })
    .where('id', '=', userId)
    .where('calendar_feed_token', 'is', null)
    .executeTakeFirst();
  if (result.numUpdatedRows && result.numUpdatedRows > 0n) return token;
  const fresh = await db
    .selectFrom('users')
    .select('calendar_feed_token')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  if (!fresh.calendar_feed_token) {
    throw new Error(`Failed to generate a calendar feed token for user ${userId}!`);
  }
  return fresh.calendar_feed_token;
}

/**
 * Generates a new feed token for the user, replacing any previous one (which
 * immediately stops working), and returns it.
 */
export async function rotateCalendarFeedToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await db
    .updateTable('users')
    .set({ calendar_feed_token: token, updated_at: new Date() })
    .where('id', '=', userId)
    .execute();
  logger.info({ userId }, 'Rotated calendar feed token');
  return token;
}

export interface FeedRange {
  start: Date;
  end: Date;
}

/** Resolves the requested range or the default window around now. */
function resolveRange(start?: string, end?: string): FeedRange {
  const now = Date.now();
  return {
    start: start ? new Date(start) : new Date(now - DEFAULT_PAST_MS),
    end: end ? new Date(end) : new Date(now + DEFAULT_FUTURE_MS),
  };
}

/**
 * Builds the personal iCalendar feed of a user: the occurrences relevant to
 * them (scope `involved` by default) across all organizations they belong
 * to, within the requested range.
 */
export async function buildPersonalCalendarFeed(
  userId: string,
  query: { scope: 'all' | 'team' | 'mine' | 'involved'; start?: string; end?: string },
): Promise<string> {
  logger.trace('calendarFeedService.buildPersonalCalendarFeed');
  const range = resolveRange(query.start, query.end);
  const organizationIds = (
    await db
      .selectFrom('user_organizations')
      .select('organization_id')
      .where('user_id', '=', userId)
      .execute()
  ).map(row => row.organization_id);

  const occurrences: EventOccurrenceResponse[] = [];
  for (const organizationId of organizationIds) {
    const rows = await getOccurrences(
      range.start,
      range.end,
      undefined,
      { scope: query.scope },
      userId,
      organizationId,
    );
    occurrences.push(...rows);
  }
  // getOccurrences sorts per organization; merge-sort the combined list.
  occurrences.sort((a, b) => a.start.localeCompare(b.start));
  const user = await db
    .selectFrom('users')
    .select('name')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  return renderCalendarFeed(occurrences, `Watodo - ${user.name}`);
}

/**
 * Builds the public iCalendar feed of an organization: all public (and
 * visible) series of the organization, optionally restricted to specific
 * series IDs. No authentication: only `is_public` series are exposed.
 */
export async function buildPublicCalendarFeed(query: {
  organizationId: string;
  seriesId?: number[];
  start?: string;
  end?: string;
}): Promise<string> {
  logger.trace('calendarFeedService.buildPublicCalendarFeed');
  const range = resolveRange(query.start, query.end);
  let occurrences = await getOccurrences(
    range.start,
    range.end,
    undefined,
    { scope: 'all', publicOnly: true },
    undefined,
    query.organizationId,
  );
  if (query.seriesId && query.seriesId.length > 0) {
    const allowed = new Set(query.seriesId);
    occurrences = occurrences.filter(occurrence => allowed.has(occurrence.seriesId));
  }
  const organization = await db
    .selectFrom('organizations')
    .select('name')
    .where('id', '=', query.organizationId)
    .executeTakeFirst();
  if (!organization) {
    throw new Error(`Organization ${query.organizationId} not found!`);
  }
  return renderCalendarFeed(occurrences, `Watodo - ${organization.name}`);
}

// --- ICS rendering ---

interface SlotInfo {
  title: string;
  isCritical: boolean;
  assignees: string[];
}

/** Escapes a text value per RFC 5545 (TEXT). */
function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n/g, '\\n')
    .replace(/\n/g, '\\n');
}

/** Folds a content line at 75 octets (UTF-8 aware), continuation lines start with a space. */
function foldIcsLine(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let remaining = line;
  let first = true;
  while (Buffer.from(remaining, 'utf8').length > (first ? 75 : 74)) {
    const limit = first ? 75 : 74;
    // Cut at a code-point boundary that keeps the byte length within the limit.
    let cut = 0;
    let used = 0;
    for (const char of remaining) {
      const charBytes = Buffer.from(char, 'utf8').length;
      if (used + charBytes > limit) break;
      used += charBytes;
      cut += char.length;
    }
    parts.push((first ? '' : ' ') + remaining.slice(0, cut));
    remaining = remaining.slice(cut);
    first = false;
  }
  parts.push((first ? '' : ' ') + remaining);
  return parts.join('\r\n');
}

/** Formats an instant as an ICS UTC date-time: YYYYMMDDTHHMMSSZ. */
function formatIcsUtc(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

/** Formats an instant as a local calendar date (YYYYMMDD) in the given IANA timezone. */
function formatIcsLocalDate(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(date)
    .replace(/-/g, '');
}

/**
 * Loads the work role slots (parent and occurrence-level) with assignee names
 * for the given occurrences, keyed the same way the occurrence list resolves
 * them: occurrence-level slots when the occurrence is materialized and has
 * its own, otherwise the parent series slots.
 */
async function fetchSlotsForOccurrences(
  occurrences: EventOccurrenceResponse[],
): Promise<Map<string, SlotInfo[]>> {
  const result = new Map<string, SlotInfo[]>();
  const seriesIds = [...new Set(occurrences.map(o => o.seriesId))];
  if (seriesIds.length === 0) return result;

  const slotRows = await db
    .selectFrom('event_work_roles')
    .select([
      'event_work_roles.id',
      'event_work_roles.event_series_id',
      'event_work_roles.event_occurrence_id',
      'event_work_roles.title',
      'event_work_roles.is_critical',
    ])
    .where('event_work_roles.event_series_id', 'in', seriesIds)
    .execute();

  const slotIds = slotRows.map(row => row.id);
  const assigneesBySlot = new Map<number, string[]>();
  if (slotIds.length > 0) {
    const assignmentRows = await db
      .selectFrom('event_work_role_assignments')
      .innerJoin('users', 'users.id', 'event_work_role_assignments.user_id')
      .select(['event_work_role_assignments.event_work_role_id', 'users.name as user_name'])
      .where('event_work_role_assignments.event_work_role_id', 'in', slotIds)
      .orderBy('users.name', 'asc')
      .execute();
    for (const row of assignmentRows) {
      const list = assigneesBySlot.get(row.event_work_role_id) ?? [];
      list.push(row.user_name);
      assigneesBySlot.set(row.event_work_role_id, list);
    }
  }

  const parentSlots = new Map<number, typeof slotRows>();
  const occurrenceSlots = new Map<number, typeof slotRows>();
  for (const row of slotRows) {
    if (row.event_occurrence_id === null) {
      const list = parentSlots.get(row.event_series_id) ?? [];
      list.push(row);
      parentSlots.set(row.event_series_id, list);
    } else {
      const list = occurrenceSlots.get(row.event_occurrence_id) ?? [];
      list.push(row);
      occurrenceSlots.set(row.event_occurrence_id, list);
    }
  }
  const toSlotInfo = (row: (typeof slotRows)[number]): SlotInfo => ({
    title: row.title,
    isCritical: row.is_critical,
    assignees: assigneesBySlot.get(row.id) ?? [],
  });
  for (const occurrence of occurrences) {
    const key = `${occurrence.seriesId}:${occurrence.occurrenceStart}`;
    const own =
      occurrence.occurrenceId !== null ? occurrenceSlots.get(occurrence.occurrenceId) : undefined;
    const slots = own && own.length > 0 ? own : (parentSlots.get(occurrence.seriesId) ?? []);
    result.set(key, slots.map(toSlotInfo));
  }
  return result;
}

/** Loads site and room names for the LOCATION property. */
async function fetchLocationNames(
  occurrences: EventOccurrenceResponse[],
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const siteIds = [
    ...new Set(occurrences.map(o => o.siteId).filter((id): id is string => id !== null)),
  ];
  const roomIds = [
    ...new Set(occurrences.map(o => o.roomId).filter((id): id is string => id !== null)),
  ];
  const siteNames = new Map<string, string>();
  if (siteIds.length > 0) {
    const rows = await db
      .selectFrom('sites')
      .select(['id', 'name'])
      .where('id', 'in', siteIds)
      .execute();
    for (const row of rows) siteNames.set(row.id, row.name);
  }
  const roomNames = new Map<string, string>();
  if (roomIds.length > 0) {
    const rows = await db
      .selectFrom('rooms')
      .select(['id', 'name'])
      .where('id', 'in', roomIds)
      .execute();
    for (const row of rows) roomNames.set(row.id, row.name);
  }
  for (const occurrence of occurrences) {
    const parts: string[] = [];
    if (occurrence.roomId && roomNames.has(occurrence.roomId)) {
      parts.push(roomNames.get(occurrence.roomId) as string);
    }
    if (occurrence.siteId && siteNames.has(occurrence.siteId)) {
      parts.push(siteNames.get(occurrence.siteId) as string);
    }
    if (occurrence.reserveWholeSite && parts.length > 0) parts.push('(whole site reserved)');
    if (parts.length > 0)
      result.set(`${occurrence.seriesId}:${occurrence.occurrenceStart}`, parts.join(', '));
  }
  return result;
}

/** Loads the timezone of each series (needed for all-day date rendering). */
async function fetchSeriesTimezones(seriesIds: number[]): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  if (seriesIds.length === 0) return result;
  const rows = await db
    .selectFrom('event_series')
    .select(['id', 'timezone'])
    .where('id', 'in', seriesIds)
    .execute();
  for (const row of rows) result.set(row.id, row.timezone);
  return result;
}

/** Renders the occurrences as an RFC 5545 iCalendar document (CRLF line endings). */
async function renderCalendarFeed(
  occurrences: EventOccurrenceResponse[],
  calendarName: string,
): Promise<string> {
  const slotsByOccurrence = await fetchSlotsForOccurrences(occurrences);
  const locationByOccurrence = await fetchLocationNames(occurrences);
  const timezonesBySeries = await fetchSeriesTimezones([
    ...new Set(occurrences.map(o => o.seriesId)),
  ]);
  const now = formatIcsUtc(new Date());

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const occurrence of occurrences) {
    const key = `${occurrence.seriesId}:${occurrence.occurrenceStart}`;
    const uid =
      occurrence.occurrenceId !== null
        ? `occurrence-${occurrence.occurrenceId}@${UID_DOMAIN}`
        : `series-${occurrence.seriesId}-${formatIcsUtc(new Date(occurrence.occurrenceStart))}@${UID_DOMAIN}`;
    const timezone = timezonesBySeries.get(occurrence.seriesId) ?? 'UTC';
    const start = new Date(occurrence.start);
    const end = new Date(occurrence.end);

    const descriptionParts: string[] = [];
    if (occurrence.description) descriptionParts.push(occurrence.description);
    descriptionParts.push(`Organization: ${occurrence.organizationName}`);
    const slots = slotsByOccurrence.get(key) ?? [];
    if (slots.length > 0) {
      descriptionParts.push('Work slots:');
      for (const slot of slots) {
        const label = slot.isCritical ? `${slot.title} (critical)` : slot.title;
        descriptionParts.push(
          slot.assignees.length > 0
            ? `- ${label}: ${slot.assignees.join(', ')}`
            : `- ${label}: unfilled`,
        );
      }
    }

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${now}`);
    if (occurrence.isAllDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsLocalDate(start, timezone)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsLocalDate(end, timezone)}`);
    } else {
      lines.push(`DTSTART:${formatIcsUtc(start)}`);
      lines.push(`DTEND:${formatIcsUtc(end)}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(occurrence.title)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`);
    const location = locationByOccurrence.get(key);
    if (location) lines.push(`LOCATION:${escapeIcsText(location)}`);
    lines.push(`STATUS:${occurrence.isCancelled ? 'CANCELLED' : 'CONFIRMED'}`);
    lines.push('SEQUENCE:0');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
