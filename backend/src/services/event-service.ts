import { addWeeks, max, startOfWeek } from 'date-fns';
import type { Transaction } from 'kysely';
import { db } from '../database.js';
import type {
  Database,
  EventComment,
  EventInfoSlot,
  EventOccurrenceRow,
  EventSeries,
  EventWorkRole,
} from '../db/types.js';
import { badRequest, forbidden, isUniqueViolation, notFound } from '../http-error.js';
import { createLogger } from '../logger.js';
import type {
  CancelOccurrenceInput,
  EventCommentPush,
  EventCommentUpdate,
  EventInfoSlotPush,
  EventInfoSlotUpdate,
  EventSeriesClone,
  EventSeriesPush,
  EventSeriesUpdate,
  EventWorkRolePush,
  EventWorkRoleUpdate,
  OccurrenceFilter,
  RecurrenceInput,
  RescheduleOccurrenceInput,
} from '../schemas/index.js';
import { usersWithAbsenceInRange } from './absence-service.js';
import { createNotificationInTx } from './notification-service.js';
import {
  anchorRecurrenceAtStart,
  buildRruleString,
  type ExpandedOccurrence,
  expandOccurrences,
  isOccurrence,
  isValidTimezone,
  MAX_OCCURRENCE_RANGE_MS,
  type OccurrenceExceptionRule,
  type RecurrenceSeriesRule,
  recurrenceFromRruleString,
  toWallClockDate,
  truncateRruleString,
} from './recurrence.js';

const logger = createLogger('event-service');

const DEFAULT_DURATION_MINUTES = 60;

/**
 * A booking conflict: an occurrence of another series in the same
 * organization that overlaps the new/changed booking and shares the same
 * room, or whose site is reserved (whole-site reservation on either side).
 * Reported as a warning on write responses, not as an error.
 */
export interface BookingConflict {
  seriesId: number;
  title: string;
  /** Original occurrence start of the conflicting occurrence. */
  occurrenceStart: string;
  /** Effective start of the conflicting occurrence (after reschedule overrides). */
  start: string;
  /** Effective end of the conflicting occurrence. */
  end: string;
  siteId: string | null;
  roomId: string | null;
  reserveWholeSite: boolean;
}

export interface EventSeriesResponse {
  id: number;
  title: string;
  description: string | null;
  calendarId: string;
  siteId: string | null;
  roomId: string | null;
  reserveWholeSite: boolean;
  start: string;
  durationMinutes: number;
  isAllDay: boolean;
  timezone: string;
  isVisible: boolean;
  isPublic: boolean;
  rrule: string | null;
  recurrence: RecurrenceInput | null;
  /** The series this one was split from ("this and all following"), if any. */
  splitFromSeriesId: number | null;
  createdAt: string;
  updatedAt: string;
  /** Booking conflicts detected by this write; only set on write responses. */
  conflicts?: BookingConflict[];
}

/** Status indicator for a single work role slot of an occurrence. */
export interface OccurrenceSlotStatus {
  slotId: number;
  title: string;
  workRoleId: number | null;
  workRoleName: string | null;
  isCritical: boolean;
  /** Number of users assigned to this slot. */
  assigneeCount: number;
}

export interface EventOccurrenceResponse {
  /** Stable ID of the materialized occurrence instance, or null if not yet materialized. */
  occurrenceId: number | null;
  seriesId: number;
  title: string;
  description: string | null;
  isAllDay: boolean;
  siteId: string | null;
  roomId: string | null;
  reserveWholeSite: boolean;
  organizationId: string;
  organizationName: string;
  occurrenceStart: string;
  start: string;
  end: string;
  isRescheduled: boolean;
  isCancelled: boolean;
  exceptionId: number | null;
  /** True when the requesting user is assigned to a work role slot of this occurrence or its series. */
  isParticipant: boolean;
  /** True when the requesting user manages this series via a connected team (team leader or manager member). */
  isManager: boolean;
  /** Work role slot status indicators for this occurrence. */
  workRoleSlots: OccurrenceSlotStatus[];
  /** Titles of critical, unfilled slots whose work role the requesting user manages for this series. */
  managedUnfilledCriticalSlots: string[];
  /** Number of info slots visible for this occurrence (occurrence-level when materialized, else parent). */
  infoSlotCount: number;
  /** How many of those info slots have a non-empty value. */
  filledInfoSlotCount: number;
}

export interface EventExceptionResponse {
  id: number;
  seriesId: number;
  occurrenceStart: string;
  isCancelled: boolean;
  overrideStart: string | null;
  overrideEnd: string | null;
  createdAt: string;
  updatedAt: string;
  /** Booking conflicts of the rescheduled occurrence; only set on reschedule. */
  conflicts?: BookingConflict[];
}

export interface EventWorkRoleAssignmentResponse {
  id: number;
  eventWorkRoleId: number;
  userId: string;
  userName: string;
  createdAt: string;
}

export interface EventWorkRoleResponse {
  id: number;
  seriesId: number;
  /** NULL = parent (series-level) slot; non-NULL = occurrence-level inherited slot. */
  occurrenceId: number | null;
  inheritedFromWorkRoleId: number | null;
  title: string;
  description: string;
  isCritical: boolean;
  workRoleId: number | null;
  workRoleName: string | null;
  assignments: EventWorkRoleAssignmentResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface EventInfoSlotResponse {
  id: number;
  seriesId: number;
  /** NULL = parent (series-level) info slot; non-NULL = occurrence-level inherited slot. */
  occurrenceId: number | null;
  inheritedFromInfoSlotId: number | null;
  title: string;
  description: string;
  /** The filled text; NULL = not filled yet. */
  value: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoleReadiness {
  workRoleId: number | null;
  workRoleName: string;
  /** Total slots for this role. */
  required: number;
  /** Slots with at least one assignee. */
  filled: number;
  isCritical: boolean;
  /** True when a critical slot is unfilled. */
  isUnfilled: boolean;
}

export interface EventReadiness {
  roles: RoleReadiness[];
  /** True when all critical slots are filled. */
  isReady: boolean;
  /** Count of critical slots that are not yet filled. */
  unfilledCriticalCount: number;
}

export interface EventCommentResponse {
  id: number;
  seriesId: number;
  userId: string;
  userName: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventOccurrenceDetailResponse {
  series: EventSeriesResponse;
  occurrence: EventOccurrenceResponse;
  /** Slots visible for this occurrence: occurrence-level + parent-level. */
  workRoles: EventWorkRoleResponse[];
  /** Parent (series-level) slots only. */
  parentWorkRoles: EventWorkRoleResponse[];
  /** Occurrence-level (inherited) slots only. */
  occurrenceWorkRoles: EventWorkRoleResponse[];
  /** Parent slots not yet imported into this occurrence. */
  missingParentWorkRoles: EventWorkRoleResponse[];
  /** Info slots visible for this occurrence (occurrence-level when materialized, otherwise parent). */
  infoSlots: EventInfoSlotResponse[];
  /** Parent (series-level) info slots only. */
  parentInfoSlots: EventInfoSlotResponse[];
  /** Occurrence-level (inherited) info slots only. */
  occurrenceInfoSlots: EventInfoSlotResponse[];
  /** Parent info slots not yet imported into this occurrence. */
  missingParentInfoSlots: EventInfoSlotResponse[];
  comments: EventCommentResponse[];
  readiness: EventReadiness;
}

type EventCommentRow = EventComment & { user_name: string };

function toRule(series: EventSeries): RecurrenceSeriesRule {
  return {
    start: series.start,
    durationMinutes: series.duration_minutes,
    rrule: series.rrule,
    timezone: series.timezone,
  };
}

function toExceptionRule(exception: EventOccurrenceRow): OccurrenceExceptionRule {
  return {
    id: exception.id,
    occurrenceStart: exception.occurrence_start,
    isCancelled: exception.is_cancelled,
    overrideStart: exception.override_start,
    overrideEnd: exception.override_end,
  };
}

function serializeSeries(series: EventSeries, conflicts?: BookingConflict[]): EventSeriesResponse {
  return {
    id: series.id,
    title: series.title,
    description: series.description,
    calendarId: series.calendar_id,
    siteId: series.site_id,
    roomId: series.room_id,
    reserveWholeSite: series.reserve_whole_site,
    start: series.start.toISOString(),
    durationMinutes: series.duration_minutes,
    isAllDay: series.is_all_day,
    timezone: series.timezone,
    isVisible: series.is_visible,
    isPublic: series.is_public,
    rrule: series.rrule,
    recurrence: series.rrule ? recurrenceFromRruleString(series, series.rrule) : null,
    splitFromSeriesId: series.split_from_series_id ?? null,
    createdAt: series.created_at.toISOString(),
    updatedAt: series.updated_at.toISOString(),
    ...(conflicts !== undefined ? { conflicts } : {}),
  };
}

/** The organization that owns a calendar (resolved via the calendar). */
export interface CalendarOrganization {
  organizationId: string;
  organizationName: string;
}

/**
 * Resolves the organization (id and name) of each given calendar, keyed by
 * calendar id. Every calendar belongs to exactly one organization.
 */
async function getCalendarOrganizations(
  calendarIds: string[],
): Promise<Map<string, CalendarOrganization>> {
  const result = new Map<string, CalendarOrganization>();
  const ids = [...new Set(calendarIds)];
  if (ids.length === 0) return result;
  const rows = await db
    .selectFrom('calendars')
    .innerJoin('organizations', 'organizations.id', 'calendars.organization_id')
    .select([
      'calendars.id as calendar_id',
      'organizations.id as organization_id',
      'organizations.name as organization_name',
    ])
    .where('calendars.id', 'in', ids)
    .execute();
  for (const row of rows) {
    result.set(row.calendar_id, {
      organizationId: row.organization_id,
      organizationName: row.organization_name,
    });
  }
  return result;
}

/**
 * Looks up the organization of a single calendar; throws when the calendar
 * has no organization (a data integrity violation).
 */
async function getCalendarOrganizationOrThrow(calendarId: string): Promise<CalendarOrganization> {
  const organization = (await getCalendarOrganizations([calendarId])).get(calendarId);
  if (!organization) {
    throw new Error(`Organization for calendar ${calendarId} not found!`);
  }
  return organization;
}

/**
 * Looks up the stable IDs of already-materialized occurrences. Unlike
 * `materializeOccurrences` this never inserts rows: read paths must not
 * create database rows. Returns a map from `${seriesId}:${occurrenceStartISO}`
 * to the occurrence ID (only for occurrences materialized by a write).
 */
async function lookupOccurrenceIds(
  occurrences: { seriesId: number; occurrenceStart: Date }[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (occurrences.length === 0) return result;
  const seriesIds = [...new Set(occurrences.map(o => o.seriesId))];
  const rows = await db
    .selectFrom('event_occurrences')
    .select(['id', 'event_series_id', 'occurrence_start'])
    .where('event_series_id', 'in', seriesIds)
    .execute();
  for (const row of rows) {
    result.set(`${row.event_series_id}:${row.occurrence_start.toISOString()}`, row.id);
  }
  return result;
}

/**
 * Materializes a single occurrence (upsert) and returns its stable ID. Called
 * by write paths (slot creation, comments, exceptions, split) so that any
 * instance with attached data gets a permanent identifier. When the
 * occurrence is first created, the series-level (parent) role requirements
 * are copied to the occurrence so it has its own independent set of work
 * roles. Existing occurrence-level requirements are never deleted.
 */
async function ensureOccurrenceMaterialized(
  seriesId: number,
  occurrenceStart: Date,
): Promise<number> {
  const inserted = await db
    .insertInto('event_occurrences')
    .values({ event_series_id: seriesId, occurrence_start: occurrenceStart })
    .onConflict(oc => oc.columns(['event_series_id', 'occurrence_start']).doNothing())
    .returning('id')
    .executeTakeFirst();
  if (inserted) {
    // Inherit parent (series-level) work role slots into the new occurrence,
    // copying any user assignments from the parent slots as well.
    const parentSlots = await db
      .selectFrom('event_work_roles')
      .select(['id', 'title', 'description', 'is_critical', 'work_role_id'])
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    if (parentSlots.length > 0) {
      const newSlots = await db
        .insertInto('event_work_roles')
        .values(
          parentSlots.map(s => ({
            event_series_id: seriesId,
            event_occurrence_id: inserted.id,
            inherited_from_work_role_id: s.id,
            title: s.title,
            description: s.description,
            is_critical: s.is_critical,
            work_role_id: s.work_role_id,
          })),
        )
        .onConflict(oc => oc.doNothing())
        .returning(['id', 'inherited_from_work_role_id'])
        .execute();
      // Copy assignments from parent slots to the corresponding new slots.
      const parentIds = parentSlots.map(s => s.id);
      const parentAssignments = await db
        .selectFrom('event_work_role_assignments')
        .select(['event_work_role_id', 'user_id'])
        .where('event_work_role_id', 'in', parentIds)
        .execute();
      const newByParent = new Map(
        newSlots
          .filter(s => s.inherited_from_work_role_id !== null)
          .map(s => [s.inherited_from_work_role_id as number, s.id]),
      );
      const assignmentRows = parentAssignments
        .map(a => {
          const newId = newByParent.get(a.event_work_role_id);
          return newId !== undefined ? { event_work_role_id: newId, user_id: a.user_id } : null;
        })
        .filter((r): r is { event_work_role_id: number; user_id: string } => r !== null);
      if (assignmentRows.length > 0) {
        await db
          .insertInto('event_work_role_assignments')
          .values(assignmentRows)
          .onConflict(oc => oc.doNothing())
          .execute();
      }
    }
    // Inherit parent (series-level) info slots into the new occurrence as well,
    // copying the parent value as the default for the occurrence's copy.
    const parentInfoSlots = await db
      .selectFrom('event_info_slots')
      .select(['id', 'title', 'description', 'value'])
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    if (parentInfoSlots.length > 0) {
      await db
        .insertInto('event_info_slots')
        .values(
          parentInfoSlots.map(s => ({
            event_series_id: seriesId,
            event_occurrence_id: inserted.id,
            inherited_from_info_slot_id: s.id,
            title: s.title,
            description: s.description,
            value: s.value,
          })),
        )
        .onConflict(oc => oc.doNothing())
        .execute();
    }
    return inserted.id;
  }
  const existing = await db
    .selectFrom('event_occurrences')
    .select('id')
    .where('event_series_id', '=', seriesId)
    .where('occurrence_start', '=', occurrenceStart)
    .executeTakeFirstOrThrow();
  return existing.id;
}

/** Per-user enrichment attached to a listed occurrence. */
export interface OccurrenceEnrichment {
  isParticipant: boolean;
  isManager: boolean;
  workRoleSlots: OccurrenceSlotStatus[];
  managedUnfilledCriticalSlots: string[];
  infoSlotCount: number;
  filledInfoSlotCount: number;
}

const EMPTY_ENRICHMENT: OccurrenceEnrichment = {
  isParticipant: false,
  isManager: false,
  workRoleSlots: [],
  managedUnfilledCriticalSlots: [],
  infoSlotCount: 0,
  filledInfoSlotCount: 0,
};

function serializeOccurrence(
  series: EventSeries,
  occurrence: ExpandedOccurrence,
  organization: CalendarOrganization,
  occurrenceId: number | null,
  enrichment: OccurrenceEnrichment = EMPTY_ENRICHMENT,
): EventOccurrenceResponse {
  return {
    occurrenceId,
    seriesId: series.id,
    title: series.title,
    description: series.description,
    isAllDay: series.is_all_day,
    siteId: series.site_id,
    roomId: series.room_id,
    reserveWholeSite: series.reserve_whole_site,
    organizationId: organization.organizationId,
    organizationName: organization.organizationName,
    occurrenceStart: occurrence.occurrenceStart.toISOString(),
    start: occurrence.start.toISOString(),
    end: occurrence.end.toISOString(),
    isRescheduled: occurrence.exception?.overrideStart != null,
    isCancelled: occurrence.exception?.isCancelled ?? false,
    exceptionId: occurrence.exception?.id ?? null,
    isParticipant: enrichment.isParticipant,
    isManager: enrichment.isManager,
    workRoleSlots: enrichment.workRoleSlots,
    managedUnfilledCriticalSlots: enrichment.managedUnfilledCriticalSlots,
    infoSlotCount: enrichment.infoSlotCount,
    filledInfoSlotCount: enrichment.filledInfoSlotCount,
  };
}

function serializeException(exception: EventOccurrenceRow): EventExceptionResponse {
  return {
    id: exception.id,
    seriesId: exception.event_series_id,
    occurrenceStart: exception.occurrence_start.toISOString(),
    isCancelled: exception.is_cancelled,
    overrideStart: exception.override_start?.toISOString() ?? null,
    overrideEnd: exception.override_end?.toISOString() ?? null,
    createdAt: exception.created_at.toISOString(),
    updatedAt: exception.updated_at.toISOString(),
  };
}

function serializeSlot(
  slot: EventWorkRole,
  workRoleName: string | null = null,
): Omit<EventWorkRoleResponse, 'assignments'> {
  return {
    id: slot.id,
    seriesId: slot.event_series_id,

    occurrenceId: slot.event_occurrence_id,
    inheritedFromWorkRoleId: slot.inherited_from_work_role_id,
    title: slot.title,
    description: slot.description,
    isCritical: slot.is_critical,
    workRoleId: slot.work_role_id,
    workRoleName,
    createdAt: slot.created_at.toISOString(),
    updatedAt: slot.updated_at.toISOString(),
  };
}

function serializeComment(comment: EventCommentRow): EventCommentResponse {
  return {
    id: comment.id,
    seriesId: comment.event_series_id,

    userId: comment.user_id,
    userName: comment.user_name,
    body: comment.body,
    createdAt: comment.created_at.toISOString(),
    updatedAt: comment.updated_at.toISOString(),
  };
}

async function getSeriesRowOrThrow(seriesId: number): Promise<EventSeries> {
  const series = await db
    .selectFrom('event_series')
    .selectAll()
    .where('id', '=', seriesId)
    .executeTakeFirst();
  if (!series) {
    throw notFound(`Event series ${seriesId} not found!`);
  }
  return series;
}

function assertOccurrence(series: EventSeries, occurrenceStart: Date): void {
  if (!isOccurrence(toRule(series), occurrenceStart)) {
    throw notFound(
      `Occurrence ${occurrenceStart.toISOString()} is not part of event series ${series.id}!`,
    );
  }
}

async function resolveOccurrenceStart(
  series: EventSeries,
  value: string | null | undefined,
): Promise<Date | null> {
  if (value === undefined || value === null) return null;
  const date = new Date(value);
  assertOccurrence(series, date);
  return date;
}

function validateRange(rangeStart: Date, rangeEnd: Date): void {
  if (rangeEnd.getTime() <= rangeStart.getTime()) {
    throw badRequest('Occurrence range end must be after the range start!');
  }
  if (rangeEnd.getTime() - rangeStart.getTime() > MAX_OCCURRENCE_RANGE_MS) {
    throw badRequest('Occurrence range is too large (maximum is about 10 years)!');
  }
}

/**
 * Resolves the timezone for a series: the explicitly given one, or the
 * default timezone of the organization that owns the calendar.
 */
async function resolveTimezone(calendarId: string, timezone?: string): Promise<string> {
  const calendar = await db
    .selectFrom('calendars')
    .innerJoin('organizations', 'organizations.id', 'calendars.organization_id')
    .select('organizations.default_timezone')
    .where('calendars.id', '=', calendarId)
    .executeTakeFirst();
  if (!calendar) {
    throw notFound(`Calendar ${calendarId} not found!`);
  }
  if (timezone !== undefined) {
    if (!isValidTimezone(timezone)) {
      throw badRequest(`Unknown timezone: ${timezone}`);
    }
    return timezone;
  }
  return calendar.default_timezone;
}

async function fetchExceptionRules(
  seriesIds: number[],
): Promise<Map<number, OccurrenceExceptionRule[]>> {
  const bySeries = new Map<number, OccurrenceExceptionRule[]>();
  if (seriesIds.length === 0) return bySeries;
  const rows = await db
    .selectFrom('event_occurrences')
    .selectAll()
    .where('event_series_id', 'in', seriesIds)
    .where(eb => eb.or([eb('is_cancelled', '=', true), eb('override_start', 'is not', null)]))
    .orderBy('occurrence_start', 'asc')
    .execute();
  for (const row of rows) {
    const list = bySeries.get(row.event_series_id) ?? [];
    list.push(toExceptionRule(row));
    bySeries.set(row.event_series_id, list);
  }
  return bySeries;
}

// --- Booking conflict detection ---

/** The location-relevant part of a series' booking. */
interface BookingRule {
  siteId: string | null;
  roomId: string | null;
  reserveWholeSite: boolean;
}

/**
 * Whether two bookings compete for the same space: they share a site and
 * either both target the same room, or either one reserves the whole site.
 * A booking without a site never conflicts.
 */
function bookingsConflict(a: BookingRule, b: BookingRule): boolean {
  if (!a.siteId || !b.siteId || a.siteId !== b.siteId) return false;
  if (a.reserveWholeSite || b.reserveWholeSite) return true;
  return a.roomId !== null && a.roomId === b.roomId;
}

/** Maximum number of conflicts reported in one response. */
const MAX_REPORTED_CONFLICTS = 100;

/** An occupied time interval of the booking being created/changed. */
interface ProposedInterval {
  occurrenceStart: Date;
  start: Date;
  end: Date;
}

/**
 * Finds the occurrences of other series in the same organization that
 * overlap the proposed intervals and compete for the same room/site.
 * Candidate series are pre-filtered by site/room in SQL, expanded over the
 * proposed range with their exceptions applied, and matched against the
 * proposed intervals with a two-pointer sweep (both sides sorted by start).
 * @param organizationId - The organization the booking belongs to.
 * @param booking - The proposed booking (site/room/reserve flag).
 * @param intervals - The proposed occurrence intervals (sorted by start).
 * @param excludeSeriesId - Series to skip entirely (the series being created/updated).
 * @param excludeOccurrence - A single occurrence to skip (the one being rescheduled/materialized).
 * @returns The conflicting occurrences, sorted by start, capped at MAX_REPORTED_CONFLICTS.
 */
async function findBookingConflicts(
  organizationId: string,
  booking: BookingRule,
  intervals: ProposedInterval[],
  excludeSeriesId: number | null,
  excludeOccurrence?: { seriesId: number; occurrenceStart: Date },
): Promise<BookingConflict[]> {
  if (!booking.siteId || intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const rangeStart = sorted[0].start;
  const rangeEnd = max(sorted.map(i => i.end));

  // Candidate series in the same organization sharing the site or room.
  let candidateQuery = db
    .selectFrom('event_series')
    .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
    .selectAll('event_series')
    .where('calendars.organization_id', '=', organizationId)
    .where(eb =>
      eb.or([
        eb('event_series.site_id', '=', booking.siteId as string),
        ...(booking.roomId !== null ? [eb('event_series.room_id', '=', booking.roomId)] : []),
      ]),
    );
  if (excludeSeriesId !== null) {
    candidateQuery = candidateQuery.where('event_series.id', '!=', excludeSeriesId);
  }
  const candidates = await candidateQuery.execute();
  const matching = candidates.filter(candidate =>
    bookingsConflict(booking, {
      siteId: candidate.site_id,
      roomId: candidate.room_id,
      reserveWholeSite: candidate.reserve_whole_site,
    }),
  );
  if (matching.length === 0) return [];

  const exceptionsBySeries = await fetchExceptionRules(matching.map(c => c.id));

  // Expand every candidate over the proposed range and collect the occupied
  // intervals that actually overlap a proposed interval (two-pointer sweep).
  const conflicting: BookingConflict[] = [];
  const seen = new Set<string>();
  for (const candidate of matching) {
    const exceptions = exceptionsBySeries.get(candidate.id) ?? [];
    const expanded = expandOccurrences(toRule(candidate), exceptions, rangeStart, rangeEnd);
    let i = 0;
    for (const occurrence of expanded) {
      if (
        excludeOccurrence &&
        candidate.id === excludeOccurrence.seriesId &&
        occurrence.occurrenceStart.getTime() === excludeOccurrence.occurrenceStart.getTime()
      ) {
        continue;
      }
      // Advance the proposed-interval pointer past intervals ending at/before
      // the candidate occurrence's start.
      while (i < sorted.length && sorted[i].end.getTime() <= occurrence.start.getTime()) i++;
      if (i >= sorted.length) break;
      if (sorted[i].start.getTime() < occurrence.end.getTime()) {
        const key = `${candidate.id}:${occurrence.occurrenceStart.toISOString()}`;
        if (!seen.has(key)) {
          seen.add(key);
          conflicting.push({
            seriesId: candidate.id,
            title: candidate.title,
            occurrenceStart: occurrence.occurrenceStart.toISOString(),
            start: occurrence.start.toISOString(),
            end: occurrence.end.toISOString(),
            siteId: candidate.site_id,
            roomId: candidate.room_id,
            reserveWholeSite: candidate.reserve_whole_site,
          });
        }
      }
    }
  }
  conflicting.sort((a, b) => a.start.localeCompare(b.start));
  return conflicting.slice(0, MAX_REPORTED_CONFLICTS);
}

/**
 * Expands a series over its whole (capped) lifetime and returns the booking
 * conflicts of its occurrences against the other series of the organization.
 * Used by the series-level write paths (create/update/config/split).
 * @param organizationId - The organization the series belongs to.
 * @param series - The series (already saved) to check.
 * @param excludeSeriesId - The series itself to skip (pass series.id).
 * @returns The conflicting occurrences, sorted by start.
 */
async function findSeriesBookingConflicts(
  organizationId: string,
  series: EventSeries,
  excludeSeriesId: number,
): Promise<BookingConflict[]> {
  const booking: BookingRule = {
    siteId: series.site_id,
    roomId: series.room_id,
    reserveWholeSite: series.reserve_whole_site,
  };
  if (!booking.siteId) return [];
  const rangeStart = series.start;
  const rangeEnd = new Date(series.start.getTime() + MAX_OCCURRENCE_RANGE_MS);
  const exceptions = (await fetchExceptionRules([series.id])).get(series.id) ?? [];
  const intervals = expandOccurrences(toRule(series), exceptions, rangeStart, rangeEnd);
  return findBookingConflicts(organizationId, booking, intervals, excludeSeriesId);
}

/**
 * Finds the booking conflicts of a single occurrence interval (used by
 * reschedule and materialize). The occurrence's own series is included, so
 * a reschedule into another occurrence of the same series is also reported;
 * only the occurrence itself is excluded.
 */
async function findOccurrenceBookingConflicts(
  organizationId: string,
  series: EventSeries,
  occurrenceStart: Date,
  start: Date,
  end: Date,
): Promise<BookingConflict[]> {
  const booking: BookingRule = {
    siteId: series.site_id,
    roomId: series.room_id,
    reserveWholeSite: series.reserve_whole_site,
  };
  return findBookingConflicts(organizationId, booking, [{ occurrenceStart, start, end }], null, {
    seriesId: series.id,
    occurrenceStart,
  });
}

/**
 * Validates the site/room part of a series push/update and derives the site
 * from the room when only a room is given. Returns the column updates to
 * apply (only for the fields present in `data`).
 */
async function resolveBookingUpdates(data: {
  siteId?: string | null;
  roomId?: string | null;
  reserveWholeSite?: boolean;
}): Promise<{
  site_id?: string | null;
  room_id?: string | null;
  reserve_whole_site?: boolean;
}> {
  const updates: {
    site_id?: string | null;
    room_id?: string | null;
    reserve_whole_site?: boolean;
  } = {};
  if (data.siteId !== undefined && data.siteId !== null) {
    const site = await db
      .selectFrom('sites')
      .select('id')
      .where('id', '=', data.siteId)
      .executeTakeFirst();
    if (!site) {
      throw notFound(`Site ${data.siteId} not found!`);
    }
  }
  if (data.roomId !== undefined && data.roomId !== null) {
    const room = await db
      .selectFrom('rooms')
      .select(['id', 'site_id'])
      .where('id', '=', data.roomId)
      .executeTakeFirst();
    if (!room) {
      throw notFound(`Room ${data.roomId} not found!`);
    }
    // Derive the site from the room when no explicit site is given.
    if (data.siteId === undefined) {
      updates.site_id = room.site_id;
    }
  }
  if (data.siteId !== undefined) updates.site_id = data.siteId;
  if (data.roomId !== undefined) updates.room_id = data.roomId;
  if (data.reserveWholeSite !== undefined) updates.reserve_whole_site = data.reserveWholeSite;
  // Clearing the room also clears a whole-site reservation.
  if (data.roomId === null) updates.reserve_whole_site = false;
  return updates;
}

async function attachAssignments(slots: EventWorkRole[]): Promise<EventWorkRoleResponse[]> {
  if (slots.length === 0) return [];

  // Fetch work role names for linked slots.
  const workRoleIds = [
    ...new Set(slots.map(j => j.work_role_id).filter((id): id is number => id !== null)),
  ];
  const workRoleNames = new Map<number, string>();
  if (workRoleIds.length > 0) {
    const rows = await db
      .selectFrom('work_roles')
      .select(['id', 'name'])
      .where('id', 'in', workRoleIds)
      .execute();
    for (const row of rows) workRoleNames.set(row.id, row.name);
  }

  const assignments = await db
    .selectFrom('event_work_role_assignments')
    .innerJoin('users', 'users.id', 'event_work_role_assignments.user_id')
    .select([
      'event_work_role_assignments.id',
      'event_work_role_assignments.event_work_role_id',
      'event_work_role_assignments.user_id',
      'event_work_role_assignments.created_at',
      'users.name as user_name',
    ])
    .where(
      'event_work_role_assignments.event_work_role_id',
      'in',
      slots.map(slot => slot.id),
    )
    .orderBy('event_work_role_assignments.id', 'asc')
    .execute();

  return slots.map(slot => ({
    ...serializeSlot(
      slot,
      slot.work_role_id !== null ? (workRoleNames.get(slot.work_role_id) ?? null) : null,
    ),
    assignments: assignments
      .filter(assignment => assignment.event_work_role_id === slot.id)
      .map(assignment => ({
        id: assignment.id,
        eventWorkRoleId: assignment.event_work_role_id,
        userId: assignment.user_id,
        userName: assignment.user_name,
        createdAt: assignment.created_at.toISOString(),
      })),
  }));
}

// --- Event series ---

export async function listEventSeries(
  organizationId: string,
  calendarId?: string,
): Promise<EventSeriesResponse[]> {
  logger.trace('eventService.listEventSeries');
  let query = db
    .selectFrom('event_series')
    .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
    .selectAll('event_series')
    .where('calendars.organization_id', '=', organizationId)
    .orderBy('start', 'asc');
  if (calendarId) {
    query = query.where('calendar_id', '=', calendarId);
  }
  const rows = await query.execute();
  return rows.map(row => serializeSeries(row));
}

export async function getEventSeries(seriesId: number): Promise<EventSeriesResponse> {
  logger.trace('eventService.getEventSeries');
  return serializeSeries(await getSeriesRowOrThrow(seriesId));
}

export async function createEventSeries(data: EventSeriesPush): Promise<EventSeriesResponse> {
  logger.trace('eventService.createEventSeries');
  const timezone = await resolveTimezone(data.calendarId, data.timezone);
  const start = new Date(data.start);
  const rrule = data.recurrence ? buildRruleString({ start, timezone }, data.recurrence) : null;
  const booking = await resolveBookingUpdates(data);

  const series = await db
    .insertInto('event_series')
    .values({
      title: data.title,
      description: data.description ?? null,
      calendar_id: data.calendarId,
      start,
      duration_minutes: data.durationMinutes ?? DEFAULT_DURATION_MINUTES,
      is_all_day: data.isAllDay ?? false,
      rrule,
      timezone,
      is_visible: data.isVisible ?? true,
      is_public: data.isPublic ?? false,
      ...(booking.site_id !== undefined ? { site_id: booking.site_id } : {}),
      ...(booking.room_id !== undefined ? { room_id: booking.room_id } : {}),
      ...(booking.reserve_whole_site !== undefined
        ? { reserve_whole_site: booking.reserve_whole_site }
        : {}),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const conflicts = await findSeriesBookingConflicts(
    organization.organizationId,
    series,
    series.id,
  );
  return serializeSeries(series, conflicts);
}

export async function updateEventSeries(
  seriesId: number,
  data: EventSeriesUpdate,
): Promise<EventSeriesResponse> {
  logger.trace('eventService.updateEventSeries');
  const existing = await getSeriesRowOrThrow(seriesId);

  const start = data.start !== undefined ? new Date(data.start) : existing.start;
  const timezone = data.timezone ?? existing.timezone;
  if (!isValidTimezone(timezone)) {
    throw badRequest(`Unknown timezone: ${timezone}`);
  }

  const calendarId = data.calendarId ?? existing.calendar_id;
  if (data.calendarId !== undefined) {
    const calendar = await db
      .selectFrom('calendars')
      .select('id')
      .where('id', '=', calendarId)
      .executeTakeFirst();
    if (!calendar) {
      throw notFound(`Calendar ${calendarId} not found!`);
    }
  }

  const rrule =
    data.recurrence !== undefined
      ? data.recurrence
        ? buildRruleString({ start, timezone }, data.recurrence)
        : null
      : existing.rrule;

  const booking = await resolveBookingUpdates(data);

  // Exceptions are keyed by occurrence start; changing the recurrence (start,
  // rule or timezone) invalidates them.
  const recurrenceChanged =
    start.getTime() !== existing.start.getTime() ||
    timezone !== existing.timezone ||
    rrule !== existing.rrule;

  const updated = await db.transaction().execute(async tx => {
    if (recurrenceChanged) {
      // Clear cancel/reschedule flags on materialized occurrences; the
      // occurrence_start keys no longer match the new recurrence.
      await tx
        .updateTable('event_occurrences')
        .set({
          is_cancelled: false,
          override_start: null,
          override_end: null,
          updated_at: new Date(),
        })
        .where('event_series_id', '=', seriesId)
        .execute();
    }

    return tx
      .updateTable('event_series')
      .set({
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        calendar_id: calendarId,
        start,
        ...(data.durationMinutes !== undefined ? { duration_minutes: data.durationMinutes } : {}),
        ...(data.isAllDay !== undefined ? { is_all_day: data.isAllDay } : {}),
        rrule,
        timezone,
        ...(data.isVisible !== undefined ? { is_visible: data.isVisible } : {}),
        ...(data.isPublic !== undefined ? { is_public: data.isPublic } : {}),
        ...booking,
        updated_at: new Date(),
      })
      .where('id', '=', seriesId)
      .returningAll()
      .executeTakeFirstOrThrow();
  });

  // Conflict check runs outside the transaction (single-connection databases
  // like PGlite deadlock when db is used inside the transaction callback).
  const organization = await getCalendarOrganizationOrThrow(updated.calendar_id);
  const conflicts = await findSeriesBookingConflicts(
    organization.organizationId,
    updated,
    seriesId,
  );
  return serializeSeries(updated, conflicts);
}

export async function deleteEventSeries(seriesId: number): Promise<void> {
  logger.trace('eventService.deleteEventSeries');
  const result = await db.deleteFrom('event_series').where('id', '=', seriesId).executeTakeFirst();
  if (result.numDeletedRows === 0n) {
    throw notFound(`Event series ${seriesId} not found!`);
  }
}

/**
 * Splits a series at the given occurrence ("edit this and all following"):
 * the edited occurrence begins a new, independent series with the given
 * parameters (fields not provided are inherited from the original series and
 * the start defaults to the split occurrence), the original series is
 * truncated so it ends just before the split occurrence, and all exceptions
 * from the split occurrence onwards are reset. The new series is linked to
 * the original via `split_from_series_id` and inherits the parent template
 * (work role slots with assignments, info slots, team links, comments).
 * Splitting at the very first
 * occurrence updates the series in place instead, so no empty leftover series
 * is created and series-wide work role slots and comments survive.
 * @param seriesId - The ID of the series to split.
 * @param occurrenceStart - The occurrence at which to split.
 * @param data - The updates for the new series.
 * @returns The newly created series.
 */
export async function splitEventSeries(
  seriesId: number,
  occurrenceStart: Date,
  data: EventSeriesUpdate,
): Promise<EventSeriesResponse> {
  logger.trace('eventService.splitEventSeries');
  const series = await getSeriesRowOrThrow(seriesId);
  assertOccurrence(series, occurrenceStart);

  const start = data.start !== undefined ? new Date(data.start) : occurrenceStart;
  const timezone = data.timezone ?? series.timezone;
  if (!isValidTimezone(timezone)) {
    throw badRequest(`Unknown timezone: ${timezone}`);
  }

  const calendarId = data.calendarId ?? series.calendar_id;
  if (data.calendarId !== undefined) {
    const calendar = await db
      .selectFrom('calendars')
      .select('id')
      .where('id', '=', calendarId)
      .executeTakeFirst();
    if (!calendar) {
      throw notFound(`Calendar ${calendarId} not found!`);
    }
  }

  // The recurrence is either given explicitly (null makes the new series a
  // one-off event) or inherited from the original series, re-anchored so the
  // new start is an occurrence of the rule.
  let recurrence: RecurrenceInput | null;
  if (data.recurrence !== undefined) {
    recurrence = data.recurrence;
  } else if (series.rrule) {
    recurrence = anchorRecurrenceAtStart(
      recurrenceFromRruleString(series, series.rrule),
      toWallClockDate(start, timezone),
    );
  } else {
    recurrence = null;
  }

  const durationMinutes = data.durationMinutes ?? series.duration_minutes;
  if (recurrence) {
    // The new series must contain its start occurrence.
    const newRule: RecurrenceSeriesRule = {
      start,
      durationMinutes,
      rrule: buildRruleString({ start, timezone }, recurrence),
      timezone,
    };
    if (!isOccurrence(newRule, start)) {
      throw badRequest('The start must be an occurrence of the recurrence rule!');
    }
  }

  const title = data.title ?? series.title;
  const description = data.description !== undefined ? data.description : series.description;
  const isAllDay = data.isAllDay ?? series.is_all_day;
  const isVisible = data.isVisible ?? series.is_visible;
  const isPublic = data.isPublic ?? series.is_public;
  const rrule = recurrence ? buildRruleString({ start, timezone }, recurrence) : null;

  // Whether the split occurrence is the first occurrence of the series.
  const earlierOccurrences = expandOccurrences(
    toRule(series),
    [],
    new Date(series.start.getTime() - 1),
    occurrenceStart,
  );
  const isFirstOccurrence = earlierOccurrences.length === 0;

  const result = await db.transaction().execute(async tx => {
    if (isFirstOccurrence) {
      const updated = await tx
        .updateTable('event_series')
        .set({
          title,
          description,
          calendar_id: calendarId,
          site_id: series.site_id,
          room_id: series.room_id,
          reserve_whole_site: series.reserve_whole_site,
          start,
          duration_minutes: durationMinutes,
          is_all_day: isAllDay,
          rrule,
          timezone,
          is_visible: isVisible,
          is_public: isPublic,
          updated_at: new Date(),
        })
        .where('id', '=', seriesId)
        .returningAll()
        .executeTakeFirstOrThrow();
      await tx
        .updateTable('event_occurrences')
        .set({
          is_cancelled: false,
          override_start: null,
          override_end: null,
          updated_at: new Date(),
        })
        .where('event_series_id', '=', seriesId)
        .where('occurrence_start', '>=', occurrenceStart)
        .execute();
      return updated;
    }

    // Truncate the original series so it ends just before the split
    // occurrence, and reset all exceptions from the split occurrence onwards.
    if (series.rrule) {
      const truncatedRrule = truncateRruleString(series, series.rrule, occurrenceStart);
      await tx
        .updateTable('event_series')
        .set({ rrule: truncatedRrule, updated_at: new Date() })
        .where('id', '=', seriesId)
        .execute();
    }
    await tx
      .updateTable('event_occurrences')
      .set({
        is_cancelled: false,
        override_start: null,
        override_end: null,
        updated_at: new Date(),
      })
      .where('event_series_id', '=', seriesId)
      .where('occurrence_start', '>=', occurrenceStart)
      .execute();

    const created = await tx
      .insertInto('event_series')
      .values({
        title,
        description,
        calendar_id: calendarId,
        site_id: series.site_id,
        room_id: series.room_id,
        reserve_whole_site: series.reserve_whole_site,
        start,
        duration_minutes: durationMinutes,
        is_all_day: isAllDay,
        rrule,
        timezone,
        is_visible: isVisible,
        is_public: isPublic,
        split_from_series_id: seriesId,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    // Copy the parent template so the new series is fully staffed and
    // organized like the original: work role slots with their assignments,
    // info slots, team links and series-level comments.
    const parentSlots = await tx
      .selectFrom('event_work_roles')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    for (const slot of parentSlots) {
      const newSlot = await tx
        .insertInto('event_work_roles')
        .values({
          event_series_id: created.id,
          event_occurrence_id: null,
          title: slot.title,
          description: slot.description,
          is_critical: slot.is_critical,
          work_role_id: slot.work_role_id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      const assignments = await tx
        .selectFrom('event_work_role_assignments')
        .selectAll()
        .where('event_work_role_id', '=', slot.id)
        .execute();
      for (const assignment of assignments) {
        await tx
          .insertInto('event_work_role_assignments')
          .values({ event_work_role_id: newSlot.id, user_id: assignment.user_id })
          .execute();
      }
    }

    const parentInfoSlots = await tx
      .selectFrom('event_info_slots')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    for (const infoSlot of parentInfoSlots) {
      await tx
        .insertInto('event_info_slots')
        .values({
          event_series_id: created.id,
          event_occurrence_id: null,
          title: infoSlot.title,
          description: infoSlot.description,
          value: infoSlot.value,
        })
        .execute();
    }

    const teamLinks = await tx
      .selectFrom('event_series_teams')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .execute();
    for (const link of teamLinks) {
      await tx
        .insertInto('event_series_teams')
        .values({ event_series_id: created.id, team_id: link.team_id })
        .execute();
    }

    const seriesComments = await tx
      .selectFrom('event_comments')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    for (const comment of seriesComments) {
      await tx
        .insertInto('event_comments')
        .values({
          event_series_id: created.id,
          event_occurrence_id: null,
          user_id: comment.user_id,
          body: comment.body,
        })
        .execute();
    }

    return created;
  });

  const organization = await getCalendarOrganizationOrThrow(result.calendar_id);
  const conflicts = await findSeriesBookingConflicts(
    organization.organizationId,
    result,
    result.id,
  );

  // Notify all series participants and managers: from the split occurrence
  // onwards the event continues as this new series.
  const splitRecipients = [
    ...(await fetchSeriesParticipantIds(seriesId)),
    ...(await fetchSeriesManagerIds(seriesId)),
  ];
  await db.transaction().execute(async tx => {
    await notifyUsers(
      tx,
      splitRecipients,
      null,
      'eventSplit',
      {
        eventTitle: result.title,
        start: occurrenceStart.toISOString(),
      },
      organization.organizationId,
    );
  });

  return serializeSeries(result, conflicts);
}

/**
 * Clones a series with a new schedule: creates an independent new series that
 * inherits the source's title, description, calendar, booking (site/room),
 * duration, visibility and timezone (each overridable in `data`), but uses
 * the given `start`/`recurrence` as its schedule. The parent template is
 * copied as well: work role slots with their assignments, info slots, team
 * links and series-level comments. The source series is left untouched and
 * the clone is not linked to it (unlike a split).
 * @param seriesId - The ID of the series to clone.
 * @param data - The new schedule plus optional field overrides.
 * @returns The newly created series.
 */
export async function cloneEventSeries(
  seriesId: number,
  data: EventSeriesClone,
): Promise<EventSeriesResponse> {
  logger.trace('eventService.cloneEventSeries');
  const series = await getSeriesRowOrThrow(seriesId);

  const calendarId = data.calendarId ?? series.calendar_id;
  if (data.calendarId !== undefined) {
    const calendar = await db
      .selectFrom('calendars')
      .select('id')
      .where('id', '=', calendarId)
      .executeTakeFirst();
    if (!calendar) {
      throw notFound(`Calendar ${calendarId} not found!`);
    }
  }

  const timezone = data.timezone ?? series.timezone;
  if (!isValidTimezone(timezone)) {
    throw badRequest(`Unknown timezone: ${timezone}`);
  }

  const start = new Date(data.start);
  const rrule = data.recurrence ? buildRruleString({ start, timezone }, data.recurrence) : null;
  const durationMinutes = data.durationMinutes ?? series.duration_minutes;
  const title = data.title ?? series.title;
  const description = data.description !== undefined ? data.description : series.description;
  const isAllDay = data.isAllDay ?? series.is_all_day;
  const isVisible = data.isVisible ?? series.is_visible;
  const isPublic = data.isPublic ?? series.is_public;

  // Booking fields given in the request are validated and applied; otherwise
  // the clone inherits the source series' booking unchanged.
  const booking = await resolveBookingUpdates(data);
  const bookingValues =
    Object.keys(booking).length > 0
      ? booking
      : {
          site_id: series.site_id,
          room_id: series.room_id,
          reserve_whole_site: series.reserve_whole_site,
        };

  const created = await db.transaction().execute(async tx => {
    const newSeries = await tx
      .insertInto('event_series')
      .values({
        title,
        description,
        calendar_id: calendarId,
        ...bookingValues,
        start,
        duration_minutes: durationMinutes,
        is_all_day: isAllDay,
        rrule,
        timezone,
        is_visible: isVisible,
        is_public: isPublic,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    // Copy the parent template so the clone is staffed and organized like the
    // original: work role slots with their assignments, info slots, team
    // links and series-level comments.
    const parentSlots = await tx
      .selectFrom('event_work_roles')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    for (const slot of parentSlots) {
      const newSlot = await tx
        .insertInto('event_work_roles')
        .values({
          event_series_id: newSeries.id,
          event_occurrence_id: null,
          title: slot.title,
          description: slot.description,
          is_critical: slot.is_critical,
          work_role_id: slot.work_role_id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      const assignments = await tx
        .selectFrom('event_work_role_assignments')
        .selectAll()
        .where('event_work_role_id', '=', slot.id)
        .execute();
      for (const assignment of assignments) {
        await tx
          .insertInto('event_work_role_assignments')
          .values({ event_work_role_id: newSlot.id, user_id: assignment.user_id })
          .execute();
      }
    }

    const parentInfoSlots = await tx
      .selectFrom('event_info_slots')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    for (const infoSlot of parentInfoSlots) {
      await tx
        .insertInto('event_info_slots')
        .values({
          event_series_id: newSeries.id,
          event_occurrence_id: null,
          title: infoSlot.title,
          description: infoSlot.description,
          value: infoSlot.value,
        })
        .execute();
    }

    const teamLinks = await tx
      .selectFrom('event_series_teams')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .execute();
    for (const link of teamLinks) {
      await tx
        .insertInto('event_series_teams')
        .values({ event_series_id: newSeries.id, team_id: link.team_id })
        .execute();
    }

    const seriesComments = await tx
      .selectFrom('event_comments')
      .selectAll()
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', 'is', null)
      .execute();
    for (const comment of seriesComments) {
      await tx
        .insertInto('event_comments')
        .values({
          event_series_id: newSeries.id,
          event_occurrence_id: null,
          user_id: comment.user_id,
          body: comment.body,
        })
        .execute();
    }

    return newSeries;
  });

  // Conflict check runs outside the transaction (single-connection databases
  // like PGlite deadlock when db is used inside the transaction callback).
  const organization = await getCalendarOrganizationOrThrow(created.calendar_id);
  const conflicts = await findSeriesBookingConflicts(
    organization.organizationId,
    created,
    created.id,
  );
  return serializeSeries(created, conflicts);
}

// --- Occurrences ---

interface MySlotAssignments {
  /** Series with a series-wide work role slot assigned to the user. */
  seriesWide: Set<number>;
  /** `${seriesId}:${occurrenceStartISO}` keys of occurrence-scoped work role slots. */
  perOccurrence: Set<string>;
}

/**
 * Collects the work role slots of the given series that are assigned to the user,
 * split into series-wide slots (applying to every occurrence) and
 * occurrence-scoped slots (keyed by the original occurrence start).
 */
async function fetchMySlotAssignments(
  seriesIds: number[],
  userId: string,
): Promise<MySlotAssignments> {
  const assignments: MySlotAssignments = { seriesWide: new Set(), perOccurrence: new Set() };
  if (seriesIds.length === 0) return assignments;
  const rows = await db
    .selectFrom('event_work_roles')
    .innerJoin(
      'event_work_role_assignments',
      'event_work_role_assignments.event_work_role_id',
      'event_work_roles.id',
    )
    .select(['event_work_roles.event_series_id', 'event_work_roles.event_occurrence_id'])
    .where('event_work_role_assignments.user_id', '=', userId)
    .where('event_work_roles.event_series_id', 'in', seriesIds)
    .execute();
  // Resolve occurrence IDs to occurrence_start keys for the mine-scope filter.
  const occIds = [
    ...new Set(rows.map(r => r.event_occurrence_id).filter((id): id is number => id !== null)),
  ];
  const occStarts = new Map<number, Date>();
  if (occIds.length > 0) {
    const occRows = await db
      .selectFrom('event_occurrences')
      .select(['id', 'event_series_id', 'occurrence_start'])
      .where('id', 'in', occIds)
      .execute();
    for (const occ of occRows) {
      occStarts.set(occ.id, occ.occurrence_start);
    }
  }
  for (const row of rows) {
    if (row.event_occurrence_id === null) {
      assignments.seriesWide.add(row.event_series_id);
    } else {
      const start = occStarts.get(row.event_occurrence_id);
      if (start) {
        assignments.perOccurrence.add(`${row.event_series_id}:${start.toISOString()}`);
      }
    }
  }
  return assignments;
}

/** Raw slot row with its work role name, as loaded for status computation. */
interface SlotStatusRow {
  id: number;
  event_series_id: number;
  event_occurrence_id: number | null;
  title: string;
  is_critical: boolean;
  work_role_id: number | null;
  work_role_name: string | null;
}

/** Team IDs of the teams the user leads or manages (manager toggle). */
async function fetchManagedTeamIds(userId: string): Promise<Set<string>> {
  const rows = await db
    .selectFrom('team_members')
    .select('team_id')
    .where('user_id', '=', userId)
    .where('is_manager', '=', true)
    .union(db.selectFrom('teams').select('id as team_id').where('team_leader_id', '=', userId))
    .execute();
  return new Set(rows.map(r => r.team_id));
}

/** Maps each series ID to the IDs of all teams connected to it. */
async function fetchSeriesTeamIds(seriesIds: number[]): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  if (seriesIds.length === 0) return result;
  const rows = await db
    .selectFrom('event_series_teams')
    .select(['event_series_id', 'team_id'])
    .where('event_series_id', 'in', seriesIds)
    .execute();
  for (const row of rows) {
    const list = result.get(row.event_series_id) ?? [];
    list.push(row.team_id);
    result.set(row.event_series_id, list);
  }
  return result;
}

/** Maps each team ID to the IDs of the work roles assigned to it. */
async function fetchTeamWorkRoleIds(teamIds: string[]): Promise<Map<string, number[]>> {
  const result = new Map<string, number[]>();
  if (teamIds.length === 0) return result;
  const rows = await db
    .selectFrom('team_work_roles')
    .select(['team_id', 'work_role_id'])
    .where('team_id', 'in', teamIds)
    .execute();
  for (const row of rows) {
    const list = result.get(row.team_id) ?? [];
    list.push(row.work_role_id);
    result.set(row.team_id, list);
  }
  return result;
}

/** Per-user series management context used for the manager flags and scope. */
interface SeriesManagementContext {
  /** Series IDs the user manages via a connected team (leader or manager member). */
  managedSeriesIds: Set<number>;
  /** seriesId -> work role IDs the user manages for that series. */
  managedWorkRolesBySeries: Map<number, Set<number>>;
}

async function buildSeriesManagementContext(
  seriesIds: number[],
  userId: string,
): Promise<SeriesManagementContext> {
  const context: SeriesManagementContext = {
    managedSeriesIds: new Set(),
    managedWorkRolesBySeries: new Map(),
  };
  const managedTeamIds = await fetchManagedTeamIds(userId);
  if (managedTeamIds.size === 0) return context;
  const seriesTeamIds = await fetchSeriesTeamIds(seriesIds);
  const teamWorkRoleIds = await fetchTeamWorkRoleIds([...managedTeamIds]);
  for (const [seriesId, teamIds] of seriesTeamIds) {
    const managed = teamIds.filter(teamId => managedTeamIds.has(teamId));
    if (managed.length === 0) continue;
    context.managedSeriesIds.add(seriesId);
    const roles = new Set<number>();
    for (const teamId of managed) {
      for (const workRoleId of teamWorkRoleIds.get(teamId) ?? []) {
        roles.add(workRoleId);
      }
    }
    context.managedWorkRolesBySeries.set(seriesId, roles);
  }
  return context;
}

// --- Notification helpers ---

/** The users managing a series: team leaders and manager members of connected teams. */
export async function fetchSeriesManagerIds(seriesId: number): Promise<string[]> {
  const teamRows = await db
    .selectFrom('event_series_teams')
    .select('team_id')
    .where('event_series_id', '=', seriesId)
    .execute();
  if (teamRows.length === 0) return [];
  const teamIds = teamRows.map(row => row.team_id);
  const teams = await db
    .selectFrom('teams')
    .select(['id', 'team_leader_id'])
    .where('id', 'in', teamIds)
    .execute();
  const managerRows = await db
    .selectFrom('team_members')
    .select('user_id')
    .where('team_id', 'in', teamIds)
    .where('is_manager', '=', true)
    .execute();
  const ids = new Set<string>();
  for (const team of teams) {
    if (team.team_leader_id) ids.add(team.team_leader_id);
  }
  for (const row of managerRows) {
    ids.add(row.user_id);
  }
  return [...ids];
}

/**
 * Users assigned to a slot visible for an occurrence: the occurrence-level
 * slots of the materialized occurrence plus the parent (series-wide) slots,
 * which cover every occurrence.
 */
async function fetchOccurrenceParticipantIds(
  seriesId: number,
  occurrenceId: number | null,
): Promise<string[]> {
  const rows = await db
    .selectFrom('event_work_roles')
    .innerJoin(
      'event_work_role_assignments',
      'event_work_role_assignments.event_work_role_id',
      'event_work_roles.id',
    )
    .select('event_work_role_assignments.user_id')
    .where('event_work_roles.event_series_id', '=', seriesId)
    .where(eb =>
      eb.or([
        eb('event_work_roles.event_occurrence_id', 'is', null),
        eb('event_work_roles.event_occurrence_id', '=', occurrenceId ?? -1),
      ]),
    )
    .execute();
  return [...new Set(rows.map(row => row.user_id))];
}

/** All users assigned to any slot of the series. */
async function fetchSeriesParticipantIds(seriesId: number): Promise<string[]> {
  const rows = await db
    .selectFrom('event_work_role_assignments')
    .innerJoin(
      'event_work_roles',
      'event_work_roles.id',
      'event_work_role_assignments.event_work_role_id',
    )
    .select('event_work_role_assignments.user_id')
    .where('event_work_roles.event_series_id', '=', seriesId)
    .execute();
  return [...new Set(rows.map(row => row.user_id))];
}

/** Display name of a slot: the linked work role's name, falling back to the slot title. */
async function getSlotRoleName(slot: {
  title: string;
  work_role_id: number | null;
}): Promise<string> {
  if (slot.work_role_id === null) return slot.title;
  const row = await db
    .selectFrom('work_roles')
    .select('name')
    .where('id', '=', slot.work_role_id)
    .executeTakeFirst();
  return row?.name ?? slot.title;
}

/** The occurrence start of a slot, when it is an occurrence-level slot. */
async function getSlotOccurrenceStart(slot: {
  event_occurrence_id: number | null;
}): Promise<Date | null> {
  if (slot.event_occurrence_id === null) return null;
  const occ = await db
    .selectFrom('event_occurrences')
    .select('occurrence_start')
    .where('id', '=', slot.event_occurrence_id)
    .executeTakeFirst();
  return occ?.occurrence_start ?? null;
}

/**
 * Sends one notification per recipient inside the caller's transaction.
 * Recipients are deduplicated; the author (when given) is excluded.
 */
async function notifyUsers(
  tx: Transaction<Database>,
  recipientIds: Iterable<string>,
  excludeUserId: string | null,
  key: string,
  params: Record<string, unknown>,
  organizationId: string,
): Promise<void> {
  const recipients = new Set(recipientIds);
  if (excludeUserId) recipients.delete(excludeUserId);
  for (const userId of recipients) {
    await createNotificationInTx(tx, userId, key, params, organizationId);
  }
}

/**
 * Fetches info slot rows (parent + occurrence-level) for the given series so
 * the occurrences list can report per-occurrence info slot summary counts
 * without extra queries per occurrence.
 */
async function fetchInfoSlotSummaryData(seriesIds: number[]): Promise<{
  forOccurrence: (seriesId: number, occurrenceId: number | null) => { value: string | null }[];
}> {
  const parentBySeries = new Map<number, { value: string | null }[]>();
  const occurrenceByOccurrence = new Map<number, { value: string | null }[]>();
  if (seriesIds.length > 0) {
    const parentRows = await db
      .selectFrom('event_info_slots')
      .select(['event_series_id', 'value'])
      .where('event_series_id', 'in', seriesIds)
      .where('event_occurrence_id', 'is', null)
      .execute();
    for (const row of parentRows) {
      const list = parentBySeries.get(row.event_series_id) ?? [];
      list.push({ value: row.value });
      parentBySeries.set(row.event_series_id, list);
    }
    const occRows = await db
      .selectFrom('event_info_slots')
      .select(['event_occurrence_id', 'value'])
      .where('event_series_id', 'in', seriesIds)
      .where('event_occurrence_id', 'is not', null)
      .execute();
    for (const row of occRows) {
      const id = row.event_occurrence_id as number;
      const list = occurrenceByOccurrence.get(id) ?? [];
      list.push({ value: row.value });
      occurrenceByOccurrence.set(id, list);
    }
  }
  return {
    forOccurrence: (seriesId, occurrenceId) => {
      if (occurrenceId !== null) {
        const occSlots = occurrenceByOccurrence.get(occurrenceId);
        if (occSlots !== undefined) return occSlots;
      }
      return parentBySeries.get(seriesId) ?? [];
    },
  };
}

/**
 * Loads all slots of the given series (parent and occurrence-level) plus the
 * assignment count per slot, for building per-occurrence slot status lists.
 */
async function fetchSlotStatusData(seriesIds: number[]): Promise<{
  parentSlotsBySeries: Map<number, SlotStatusRow[]>;
  occurrenceSlotsByOccurrence: Map<number, SlotStatusRow[]>;
  assigneeCountBySlot: Map<number, number>;
}> {
  const parentSlotsBySeries = new Map<number, SlotStatusRow[]>();
  const occurrenceSlotsByOccurrence = new Map<number, SlotStatusRow[]>();
  const assigneeCountBySlot = new Map<number, number>();
  if (seriesIds.length === 0) {
    return { parentSlotsBySeries, occurrenceSlotsByOccurrence, assigneeCountBySlot };
  }
  const slotRows = await db
    .selectFrom('event_work_roles')
    .leftJoin('work_roles', 'work_roles.id', 'event_work_roles.work_role_id')
    .select([
      'event_work_roles.id',
      'event_work_roles.event_series_id',
      'event_work_roles.event_occurrence_id',
      'event_work_roles.title',
      'event_work_roles.is_critical',
      'event_work_roles.work_role_id',
      'work_roles.name as work_role_name',
    ])
    .where('event_work_roles.event_series_id', 'in', seriesIds)
    .execute();
  for (const row of slotRows) {
    if (row.event_occurrence_id === null) {
      const list = parentSlotsBySeries.get(row.event_series_id) ?? [];
      list.push(row);
      parentSlotsBySeries.set(row.event_series_id, list);
    } else {
      const list = occurrenceSlotsByOccurrence.get(row.event_occurrence_id) ?? [];
      list.push(row);
      occurrenceSlotsByOccurrence.set(row.event_occurrence_id, list);
    }
  }
  const slotIds = slotRows.map(r => r.id);
  if (slotIds.length > 0) {
    const countRows = await db
      .selectFrom('event_work_role_assignments')
      .select(['event_work_role_id', db.fn.countAll().as('count')])
      .where('event_work_role_id', 'in', slotIds)
      .groupBy('event_work_role_id')
      .execute();
    for (const row of countRows) {
      assigneeCountBySlot.set(row.event_work_role_id, Number(row.count));
    }
  }
  return { parentSlotsBySeries, occurrenceSlotsByOccurrence, assigneeCountBySlot };
}

/**
 * Computes the slot status indicators and managed-critical warnings for one
 * occurrence. Occurrence-level slots are used when the occurrence is
 * materialized and has its own slots; otherwise the parent (series-level)
 * slots apply.
 */
function computeOccurrenceEnrichment(
  seriesId: number,
  occurrenceId: number | null,
  isParticipant: boolean,
  isManager: boolean,
  management: SeriesManagementContext | null,
  slotData: {
    parentSlotsBySeries: Map<number, SlotStatusRow[]>;
    occurrenceSlotsByOccurrence: Map<number, SlotStatusRow[]>;
    assigneeCountBySlot: Map<number, number>;
  },
): OccurrenceEnrichment {
  const occurrenceSlots =
    occurrenceId !== null ? (slotData.occurrenceSlotsByOccurrence.get(occurrenceId) ?? []) : [];
  const slots =
    occurrenceSlots.length > 0
      ? occurrenceSlots
      : (slotData.parentSlotsBySeries.get(seriesId) ?? []);
  const workRoleSlots: OccurrenceSlotStatus[] = slots.map(slot => ({
    slotId: slot.id,
    title: slot.title,
    workRoleId: slot.work_role_id,
    workRoleName: slot.work_role_name,
    isCritical: slot.is_critical,
    assigneeCount: slotData.assigneeCountBySlot.get(slot.id) ?? 0,
  }));
  const managedRoles = management?.managedWorkRolesBySeries.get(seriesId);
  const managedUnfilledCriticalSlots = workRoleSlots
    .filter(
      slot =>
        slot.isCritical &&
        slot.assigneeCount === 0 &&
        slot.workRoleId !== null &&
        managedRoles?.has(slot.workRoleId),
    )
    .map(slot => slot.title);
  return {
    isParticipant,
    isManager,
    workRoleSlots,
    managedUnfilledCriticalSlots,
    infoSlotCount: 0,
    filledInfoSlotCount: 0,
  };
}

/**
 * Lists the occurrences of all visible series within a time range, optionally
 * narrowed down by organization, calendar, location, team and scope. The
 * `mine` scope keeps only occurrences the user is assigned to (via a
 * series-wide or occurrence-scoped work role slot); the `team` scope keeps only
 * series linked to a team the user belongs to; the `involved` scope keeps only
 * occurrences the user is a participant of or a manager of. Every occurrence
 * carries participant/manager flags and work role slot status indicators.
 * @param rangeStart - Start of the range (inclusive).
 * @param rangeEnd - End of the range (inclusive).
 * @param calendarId - Optional calendar to restrict the series to.
 * @param filter - Optional location, team and scope filters.
 * @param userId - The current user, required for the `mine`, `team` and `involved` scopes.
 * @param organizationId - Optional organization to restrict the series to.
 * @returns The occurrences in the range, sorted by start.
 */
export async function getOccurrences(
  rangeStart: Date,
  rangeEnd: Date,
  calendarId?: string,
  filter?: OccurrenceFilter,
  userId?: string,
  organizationId?: string,
): Promise<EventOccurrenceResponse[]> {
  logger.trace('eventService.getOccurrences');
  validateRange(rangeStart, rangeEnd);
  if (filter?.scope && filter.scope !== 'all' && !userId) {
    throw badRequest('A user is required for the selected scope!');
  }

  let query = db
    .selectFrom('event_series')
    .selectAll('event_series')
    .where('is_visible', '=', true);
  if (filter?.publicOnly) {
    query = query.where('is_public', '=', true);
  }
  if (calendarId) {
    query = query.where('calendar_id', '=', calendarId);
  }
  if (organizationId) {
    query = query
      .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
      .where('calendars.organization_id', '=', organizationId);
  }
  if (filter?.siteId) {
    query = query.where('site_id', '=', filter.siteId);
  }
  if (filter?.roomId) {
    query = query.where('room_id', '=', filter.roomId);
  }
  if (filter?.teamId) {
    query = query
      .innerJoin('event_series_teams', 'event_series_teams.event_series_id', 'event_series.id')
      .where('event_series_teams.team_id', '=', filter.teamId);
  }
  if (filter?.scope === 'team' && userId) {
    query = query
      .innerJoin(
        'event_series_teams as scope_teams',
        'scope_teams.event_series_id',
        'event_series.id',
      )
      .innerJoin('team_members', 'team_members.team_id', 'scope_teams.team_id')
      .where('team_members.user_id', '=', userId)
      .groupBy('event_series.id');
  }
  const series = await query.orderBy('event_series.start', 'asc').execute();
  const seriesIds = series.map(row => row.id);
  const exceptionsBySeries = await fetchExceptionRules(seriesIds);
  const organizationsByCalendar = await getCalendarOrganizations(
    series.map(row => row.calendar_id),
  );
  const myAssignments = userId ? await fetchMySlotAssignments(seriesIds, userId) : null;
  const management = userId ? await buildSeriesManagementContext(seriesIds, userId) : null;

  const occurrences: EventOccurrenceResponse[] = [];
  const allExpanded: {
    series: EventSeries;
    occurrence: ExpandedOccurrence;
    isParticipant: boolean;
    isManager: boolean;
  }[] = [];
  for (const row of series) {
    const exceptions = exceptionsBySeries.get(row.id) ?? [];
    const organization = organizationsByCalendar.get(row.calendar_id);
    if (!organization) {
      throw new Error(`Organization for calendar ${row.calendar_id} not found!`);
    }
    const isManager = management?.managedSeriesIds.has(row.id) ?? false;
    for (const occurrence of expandOccurrences(toRule(row), exceptions, rangeStart, rangeEnd)) {
      const key = `${row.id}:${occurrence.occurrenceStart.toISOString()}`;
      const isParticipant = myAssignments
        ? myAssignments.seriesWide.has(row.id) || myAssignments.perOccurrence.has(key)
        : false;
      if (filter?.scope === 'mine' && !isParticipant) {
        continue;
      }
      if (filter?.scope === 'involved' && !isParticipant && !isManager) {
        continue;
      }
      allExpanded.push({ series: row, occurrence, isParticipant, isManager });
    }
  }

  // Look up already-materialized occurrence IDs (read path: never insert).
  const occurrenceIds = await lookupOccurrenceIds(
    allExpanded.map(e => ({
      seriesId: e.series.id,
      occurrenceStart: e.occurrence.occurrenceStart,
    })),
  );
  const slotData = await fetchSlotStatusData(seriesIds);
  const infoSlotData = await fetchInfoSlotSummaryData(seriesIds);

  for (const { series: row, occurrence, isParticipant, isManager } of allExpanded) {
    const organization = organizationsByCalendar.get(row.calendar_id);
    if (!organization) {
      throw new Error(`Organization for calendar ${row.calendar_id} not found!`);
    }
    const key = `${row.id}:${occurrence.occurrenceStart.toISOString()}`;
    const occurrenceId = occurrenceIds.get(key) ?? null;
    const enrichment = computeOccurrenceEnrichment(
      row.id,
      occurrenceId,
      isParticipant,
      isManager,
      management,
      slotData,
    );
    const infoSlots = infoSlotData.forOccurrence(row.id, occurrenceId);
    enrichment.infoSlotCount = infoSlots.length;
    enrichment.filledInfoSlotCount = infoSlots.filter(
      s => s.value !== null && s.value !== '',
    ).length;
    occurrences.push(serializeOccurrence(row, occurrence, organization, occurrenceId, enrichment));
  }
  occurrences.sort((a, b) => a.start.localeCompare(b.start));
  // Staffing filters: only non-cancelled occurrences with unfilled slots.
  const staffingFiltered = occurrences.filter(o => {
    if (o.isCancelled) return false;
    if (filter?.criticalOnly) {
      return o.workRoleSlots.some(s => s.isCritical && s.assigneeCount === 0);
    }
    if (filter?.unfilledOnly) {
      return o.workRoleSlots.some(s => s.assigneeCount === 0);
    }
    return true;
  });
  return filter?.unfilledOnly || filter?.criticalOnly ? staffingFiltered : occurrences;
}

export async function getSeriesOccurrences(
  seriesId: number,
  rangeStart: Date,
  rangeEnd: Date,
  userId?: string,
): Promise<EventOccurrenceResponse[]> {
  logger.trace('eventService.getSeriesOccurrences');
  validateRange(rangeStart, rangeEnd);

  const series = await getSeriesRowOrThrow(seriesId);
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const exceptions = (await fetchExceptionRules([seriesId])).get(seriesId) ?? [];
  const expanded = expandOccurrences(toRule(series), exceptions, rangeStart, rangeEnd);
  const occurrenceIds = await lookupOccurrenceIds(
    expanded.map(o => ({ seriesId, occurrenceStart: o.occurrenceStart })),
  );
  const myAssignments = userId ? await fetchMySlotAssignments([seriesId], userId) : null;
  const management = userId ? await buildSeriesManagementContext([seriesId], userId) : null;
  const slotData = await fetchSlotStatusData([seriesId]);
  return expanded.map(occurrence => {
    const key = `${seriesId}:${occurrence.occurrenceStart.toISOString()}`;
    const occurrenceId = occurrenceIds.get(key) ?? null;
    const isParticipant = myAssignments
      ? myAssignments.seriesWide.has(seriesId) || myAssignments.perOccurrence.has(key)
      : false;
    const isManager = management?.managedSeriesIds.has(seriesId) ?? false;
    const enrichment = computeOccurrenceEnrichment(
      seriesId,
      occurrenceId,
      isParticipant,
      isManager,
      management,
      slotData,
    );
    return serializeOccurrence(series, occurrence, organization, occurrenceId, enrichment);
  });
}

/** A work role slot of an occurrence that a user is assigned to. */
export interface UserEventAssignmentRole {
  slotId: number;
  title: string;
  workRoleId: number | null;
  workRoleName: string | null;
  isCritical: boolean;
}

/** An occurrence together with the slots the user is assigned to. */
export interface UserEventAssignment {
  occurrenceId: number | null;
  seriesId: number;
  title: string;
  organizationId: string;
  organizationName: string;
  occurrenceStart: string;
  start: string;
  end: string;
  isRescheduled: boolean;
  isCancelled: boolean;
  /** The effective work role slots of this occurrence the user is assigned to. */
  roles: UserEventAssignmentRole[];
}

export interface PaginatedUserEventAssignments {
  items: UserEventAssignment[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Lists the occurrences of an organization's visible series within a time
 * range that the given user is assigned to (via an effective work role slot),
 * together with the slots (roles) they are assigned to. Paginated.
 * @param organizationId - The organization to restrict the series to.
 * @param targetUserId - The user whose assignments are listed.
 * @param rangeStart - Start of the range (inclusive).
 * @param rangeEnd - End of the range (inclusive).
 * @param page - Zero-based page number.
 * @param limit - Page size.
 * @returns The paginated assignments, sorted by start.
 */
export async function getUserEventAssignments(
  organizationId: string,
  targetUserId: string,
  rangeStart: Date,
  rangeEnd: Date,
  page: number,
  limit: number,
): Promise<PaginatedUserEventAssignments> {
  logger.trace('eventService.getUserEventAssignments');
  validateRange(rangeStart, rangeEnd);

  // The target user must belong to the organization.
  const membership = await db
    .selectFrom('user_organizations')
    .select('id')
    .where('user_id', '=', targetUserId)
    .where('organization_id', '=', organizationId)
    .executeTakeFirst();
  if (!membership) {
    throw notFound(`User ${targetUserId} is not a member of organization ${organizationId}!`);
  }

  const series = await db
    .selectFrom('event_series')
    .selectAll('event_series')
    .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
    .where('calendars.organization_id', '=', organizationId)
    .where('is_visible', '=', true)
    .orderBy('event_series.start', 'asc')
    .execute();
  const seriesIds = series.map(row => row.id);
  const exceptionsBySeries = await fetchExceptionRules(seriesIds);
  const organizationsByCalendar = await getCalendarOrganizations(
    series.map(row => row.calendar_id),
  );

  const expanded: { series: EventSeries; occurrence: ExpandedOccurrence }[] = [];
  for (const row of series) {
    const exceptions = exceptionsBySeries.get(row.id) ?? [];
    for (const occurrence of expandOccurrences(toRule(row), exceptions, rangeStart, rangeEnd)) {
      expanded.push({ series: row, occurrence });
    }
  }
  const occurrenceIds = await lookupOccurrenceIds(
    expanded.map(e => ({ seriesId: e.series.id, occurrenceStart: e.occurrence.occurrenceStart })),
  );

  // All slots of the involved series plus the target user's assignments on them.
  const slotData = await fetchSlotStatusData(seriesIds);
  const allSlotIds = [
    ...[...slotData.parentSlotsBySeries.values()].flat().map(s => s.id),
    ...[...slotData.occurrenceSlotsByOccurrence.values()].flat().map(s => s.id),
  ];
  const assignedSlotIds = new Set<number>();
  if (allSlotIds.length > 0) {
    const assignmentRows = await db
      .selectFrom('event_work_role_assignments')
      .select('event_work_role_id')
      .where('user_id', '=', targetUserId)
      .where('event_work_role_id', 'in', allSlotIds)
      .execute();
    for (const row of assignmentRows) {
      assignedSlotIds.add(row.event_work_role_id);
    }
  }

  const items: UserEventAssignment[] = [];
  for (const { series: row, occurrence } of expanded) {
    const organization = organizationsByCalendar.get(row.calendar_id);
    if (!organization) {
      throw new Error(`Organization for calendar ${row.calendar_id} not found!`);
    }
    const key = `${row.id}:${occurrence.occurrenceStart.toISOString()}`;
    const occurrenceId = occurrenceIds.get(key) ?? null;
    // Effective slots: occurrence-level when the occurrence is materialized
    // and has its own slots, otherwise the parent (series-level) slots.
    const occurrenceSlots =
      occurrenceId !== null ? (slotData.occurrenceSlotsByOccurrence.get(occurrenceId) ?? []) : [];
    const slots =
      occurrenceSlots.length > 0
        ? occurrenceSlots
        : (slotData.parentSlotsBySeries.get(row.id) ?? []);
    const roles: UserEventAssignmentRole[] = slots
      .filter(slot => assignedSlotIds.has(slot.id))
      .map(slot => ({
        slotId: slot.id,
        title: slot.title,
        workRoleId: slot.work_role_id,
        workRoleName: slot.work_role_name,
        isCritical: slot.is_critical,
      }));
    if (roles.length === 0) continue;
    items.push({
      occurrenceId,
      seriesId: row.id,
      title: row.title,
      organizationId: organization.organizationId,
      organizationName: organization.organizationName,
      occurrenceStart: occurrence.occurrenceStart.toISOString(),
      start: occurrence.start.toISOString(),
      end: occurrence.end.toISOString(),
      isRescheduled: occurrence.exception?.overrideStart != null,
      isCancelled: occurrence.exception?.isCancelled ?? false,
      roles,
    });
  }
  items.sort((a, b) => a.start.localeCompare(b.start));
  return {
    items: items.slice(page * limit, page * limit + limit),
    total: items.length,
    page,
    limit,
  };
}

export async function getOccurrenceDetail(
  seriesId: number,
  occurrenceStart: Date,
): Promise<EventOccurrenceDetailResponse> {
  logger.trace('eventService.getOccurrenceDetail');

  const series = await getSeriesRowOrThrow(seriesId);
  assertOccurrence(series, occurrenceStart);
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);

  const exceptions = (await fetchExceptionRules([seriesId])).get(seriesId) ?? [];
  const exception = exceptions.find(
    entry => entry.occurrenceStart.getTime() === occurrenceStart.getTime(),
  );

  let start = occurrenceStart;
  let end = new Date(occurrenceStart.getTime() + series.duration_minutes * 60 * 1000);
  if (exception?.overrideStart) {
    start = exception.overrideStart;
    end = exception.overrideEnd ?? new Date(start.getTime() + series.duration_minutes * 60 * 1000);
  }

  // Look up the stable ID if the occurrence has been materialized (read path:
  // do not insert).
  const occurrenceIds = await lookupOccurrenceIds([{ seriesId, occurrenceStart }]);
  const occurrenceId = occurrenceIds.get(`${seriesId}:${occurrenceStart.toISOString()}`) ?? null;

  // Slots: occurrence-level (inherited) + parent-level, plus the missing ones.
  const slots = await listEventWorkRoles(seriesId, { occurrenceStart });
  const parentWorkRoles = await listEventWorkRoles(seriesId, { parentOnly: true });
  const occurrenceWorkRoles =
    occurrenceId !== null
      ? await listEventWorkRoles(seriesId, { occurrenceId, occurrenceOnly: true })
      : [];
  // A parent slot is "missing" when the occurrence has fewer slots for that
  // work role than the parent (manual occurrence slots count too, not just
  // inherited ones). Ad-hoc slots without a work role are matched by
  // inherited_from_work_role_id only.
  const occCountByRole = new Map<number, number>();
  const inheritedParentIds = new Set<number>();
  for (const j of occurrenceWorkRoles) {
    if (j.workRoleId !== null) {
      occCountByRole.set(j.workRoleId, (occCountByRole.get(j.workRoleId) ?? 0) + 1);
    }
    if (j.inheritedFromWorkRoleId !== null) inheritedParentIds.add(j.inheritedFromWorkRoleId);
  }
  const parentCountByRole = new Map<number, number>();
  for (const j of parentWorkRoles) {
    if (j.workRoleId !== null) {
      parentCountByRole.set(j.workRoleId, (parentCountByRole.get(j.workRoleId) ?? 0) + 1);
    }
  }
  const missingParentWorkRoles = parentWorkRoles.filter(j => {
    if (j.workRoleId !== null) {
      const parentCount = parentCountByRole.get(j.workRoleId) ?? 0;
      const occCount = occCountByRole.get(j.workRoleId) ?? 0;
      if (occCount < parentCount) {
        // Consume one "missing" per parent slot beyond the occurrence count.
        occCountByRole.set(j.workRoleId, occCount + 1);
        parentCountByRole.set(j.workRoleId, parentCount - 1);
        return true;
      }
      return false;
    }
    return !inheritedParentIds.has(j.id);
  });

  // Info slots: occurrence-level (inherited) + parent-level, plus the missing ones.
  const parentInfoSlots = await listEventInfoSlots(seriesId, { parentOnly: true });
  const occurrenceInfoSlots =
    occurrenceId !== null
      ? await listEventInfoSlots(seriesId, { occurrenceId, occurrenceOnly: true })
      : [];
  const inheritedParentInfoSlotIds = new Set(
    occurrenceInfoSlots
      .map(s => s.inheritedFromInfoSlotId)
      .filter((id): id is number => id !== null),
  );
  const missingParentInfoSlots = parentInfoSlots.filter(s => !inheritedParentInfoSlotIds.has(s.id));
  const infoSlots = occurrenceId !== null ? occurrenceInfoSlots : parentInfoSlots;

  const comments = await listEventComments(seriesId, occurrenceStart);
  const readiness = await computeReadiness(seriesId, occurrenceStart);

  return {
    series: serializeSeries(series),
    occurrence: {
      occurrenceId,
      seriesId: series.id,
      title: series.title,
      description: series.description,
      isAllDay: series.is_all_day,
      siteId: series.site_id,
      roomId: series.room_id,
      reserveWholeSite: series.reserve_whole_site,
      organizationId: organization.organizationId,
      organizationName: organization.organizationName,
      occurrenceStart: occurrenceStart.toISOString(),
      start: start.toISOString(),
      end: end.toISOString(),
      isRescheduled: exception?.overrideStart != null,
      isCancelled: exception?.isCancelled ?? false,
      exceptionId: exception?.id ?? null,
      isParticipant: false,
      isManager: false,
      workRoleSlots: [],
      managedUnfilledCriticalSlots: [],
      infoSlotCount: infoSlots.length,
      filledInfoSlotCount: infoSlots.filter(s => s.value !== null && s.value !== '').length,
    },
    workRoles: slots,
    parentWorkRoles,
    occurrenceWorkRoles,
    missingParentWorkRoles,
    infoSlots,
    parentInfoSlots,
    occurrenceInfoSlots,
    missingParentInfoSlots,
    comments,
    readiness,
  };
}

/**
 * Resolves an occurrence reference to (seriesId, occurrenceStart). The ref is
 * either a numeric stable ID of a materialized occurrence, or a temporary
 * key of the form `tmp:{seriesId}:{occurrenceStartISO}` for an instance that
 * has not been materialized yet (read-only view).
 * @param ref - The occurrence reference from the URL.
 * @returns The series ID and occurrence start.
 */
export async function resolveOccurrenceRef(
  ref: string,
): Promise<{ seriesId: number; occurrenceStart: Date }> {
  logger.trace('eventService.resolveOccurrenceRef');
  if (/^\d+$/.test(ref)) {
    const occurrence = await db
      .selectFrom('event_occurrences')
      .selectAll()
      .where('id', '=', Number.parseInt(ref, 10))
      .executeTakeFirst();
    if (!occurrence) {
      throw notFound(`Event occurrence ${ref} not found!`);
    }
    return {
      seriesId: occurrence.event_series_id,
      occurrenceStart: occurrence.occurrence_start,
    };
  }
  const tmpMatch = /^tmp:(\d+):(.+)$/.exec(ref);
  if (tmpMatch) {
    const seriesId = Number.parseInt(tmpMatch[1], 10);
    const occurrenceStart = new Date(tmpMatch[2]);
    if (Number.isNaN(seriesId) || Number.isNaN(occurrenceStart.getTime())) {
      throw badRequest(`Invalid temporary occurrence reference: ${ref}`);
    }
    return { seriesId, occurrenceStart };
  }
  throw badRequest(`Invalid occurrence reference: ${ref}`);
}

/**
 * Gets the detail of a single occurrence by its reference (stable ID or
 * temporary key). Temporary refs are resolved without materializing.
 * @param ref - The occurrence reference from the URL.
 * @returns The occurrence detail.
 */
export async function getOccurrenceDetailByRef(
  ref: string,
): Promise<EventOccurrenceDetailResponse> {
  logger.trace('eventService.getOccurrenceDetailByRef');
  const { seriesId, occurrenceStart } = await resolveOccurrenceRef(ref);
  return getOccurrenceDetail(seriesId, occurrenceStart);
}

/** Result of materializing an occurrence: its stable ID plus booking conflicts. */
export interface MaterializeOccurrenceResult {
  occurrenceId: number;
  conflicts: BookingConflict[];
}

/**
 * Materializes an occurrence referenced by ref (numeric ID or tmp key) and
 * returns its stable ID together with the booking conflicts of the
 * occurrence's effective time range. On first creation, parent slots and
 * their assignments are inherited.
 * @param ref - The occurrence reference.
 * @returns The stable occurrence ID and the booking conflicts.
 */
export async function materializeOccurrenceByRef(
  ref: string,
): Promise<MaterializeOccurrenceResult> {
  logger.trace('eventService.materializeOccurrenceByRef');
  const { seriesId, occurrenceStart } = await resolveOccurrenceRef(ref);
  const occurrenceId = await ensureOccurrenceMaterialized(seriesId, occurrenceStart);

  const series = await getSeriesRowOrThrow(seriesId);
  assertOccurrence(series, occurrenceStart);
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const exceptions = (await fetchExceptionRules([seriesId])).get(seriesId) ?? [];
  const exception = exceptions.find(
    entry => entry.occurrenceStart.getTime() === occurrenceStart.getTime(),
  );
  let start = occurrenceStart;
  let end = new Date(occurrenceStart.getTime() + series.duration_minutes * 60 * 1000);
  if (exception?.overrideStart) {
    start = exception.overrideStart;
    end = exception.overrideEnd ?? new Date(start.getTime() + series.duration_minutes * 60 * 1000);
  }
  const conflicts = await findOccurrenceBookingConflicts(
    organization.organizationId,
    series,
    occurrenceStart,
    start,
    end,
  );
  return { occurrenceId, conflicts };
}

/**
 * Resolves a ref to a materialized occurrence ID, materializing on write.
 * Read endpoints should use resolveOccurrenceRef + lookup instead.
 */

// --- Occurrence-scoped work role slots ---

/** Lists the work role slots scoped to a materialized occurrence. */
export async function listOccurrenceWorkRoles(
  occurrenceId: number,
): Promise<EventWorkRoleResponse[]> {
  const occ = await db
    .selectFrom('event_occurrences')
    .select('event_series_id')
    .where('id', '=', occurrenceId)
    .executeTakeFirst();
  if (!occ) throw notFound(`Event occurrence ${occurrenceId} not found!`);
  return listEventWorkRoles(occ.event_series_id, { occurrenceId, occurrenceOnly: true });
}

/** Creates a work role slot scoped to the occurrence. */
export async function createOccurrenceWorkRole(
  occurrenceId: number,
  data: EventWorkRolePush,
): Promise<EventWorkRoleResponse> {
  const occ = await db
    .selectFrom('event_occurrences')
    .select(['event_series_id', 'occurrence_start'])
    .where('id', '=', occurrenceId)
    .executeTakeFirst();
  if (!occ) throw notFound(`Event occurrence ${occurrenceId} not found!`);
  return createEventWorkRole(occ.event_series_id, {
    ...data,
    occurrenceStart: occ.occurrence_start.toISOString(),
    occurrenceId,
  });
}

/**
 * Resolves a slot referenced by an occurrence-scoped endpoint. When the given
 * slot ID is a parent (series-level) slot - which the occurrence page shows
 * before the occurrence is materialized - the occurrence-level copy inherited
 * from that parent slot is resolved instead. Parent slots themselves are
 * never returned here, so occurrence-scoped writes never modify them.
 */
async function getOccurrenceSlotOrThrow(occurrenceId: number, workRoleId: number) {
  const slot = await db
    .selectFrom('event_work_roles')
    .selectAll()
    .where('id', '=', workRoleId)
    .where('event_occurrence_id', '=', occurrenceId)
    .executeTakeFirst();
  if (slot) {
    return slot;
  }
  const occurrence = await db
    .selectFrom('event_occurrences')
    .select('event_series_id')
    .where('id', '=', occurrenceId)
    .executeTakeFirst();
  if (!occurrence) {
    throw notFound(`Event occurrence ${occurrenceId} not found!`);
  }
  const inheritedCopy = await db
    .selectFrom('event_work_roles')
    .selectAll()
    .where('event_series_id', '=', occurrence.event_series_id)
    .where('event_occurrence_id', '=', occurrenceId)
    .where('inherited_from_work_role_id', '=', workRoleId)
    .executeTakeFirst();
  if (!inheritedCopy) {
    throw notFound(`Work role slot ${workRoleId} not found in occurrence ${occurrenceId}!`);
  }
  return inheritedCopy;
}

/**
 * Updates a slot that belongs to the occurrence. When the given slot ID is a
 * parent (series-level) slot, the occurrence-level copy inherited from it is
 * updated instead; parent slots themselves are never modified here.
 */
export async function updateOccurrenceWorkRole(
  occurrenceId: number,
  workRoleId: number,
  data: EventWorkRoleUpdate,
): Promise<EventWorkRoleResponse> {
  const slot = await getOccurrenceSlotOrThrow(occurrenceId, workRoleId);
  return updateEventWorkRole(slot.event_series_id, slot.id, data);
}

/** Deletes a slot that belongs to the occurrence; parent slots are never deleted. */
export async function deleteOccurrenceWorkRole(
  occurrenceId: number,
  workRoleId: number,
): Promise<void> {
  const slot = await getOccurrenceSlotOrThrow(occurrenceId, workRoleId);
  await db.deleteFrom('event_work_roles').where('id', '=', slot.id).execute();
}

/** Assigns a user to an occurrence slot. */
export async function assignUserToOccurrenceWorkRole(
  occurrenceId: number,
  workRoleId: number,
  userId: string,
): Promise<EventWorkRoleAssignmentResponse> {
  const slot = await getOccurrenceSlotOrThrow(occurrenceId, workRoleId);
  return assignUserToWorkRole(slot.event_series_id, slot.id, userId);
}

/** Removes an assignment from an occurrence slot. */
export async function unassignUserFromOccurrenceWorkRole(
  occurrenceId: number,
  workRoleId: number,
  assignmentId: number,
): Promise<void> {
  const slot = await getOccurrenceSlotOrThrow(occurrenceId, workRoleId);
  // The occurrence page lists the parent slot's assignments before the
  // occurrence is materialized: when the given assignment ID belongs to the
  // parent slot, remove the copy inherited by this occurrence's slot instead.
  const assignment = await db
    .selectFrom('event_work_role_assignments')
    .select(['id', 'event_work_role_id', 'user_id'])
    .where('id', '=', assignmentId)
    .executeTakeFirst();
  let assignmentToDelete = assignmentId;
  if (assignment && assignment.event_work_role_id !== slot.id) {
    if (assignment.event_work_role_id !== workRoleId) {
      throw notFound(`Assignment ${assignmentId} not found in occurrence ${occurrenceId}!`);
    }
    const inheritedAssignment = await db
      .selectFrom('event_work_role_assignments')
      .select('id')
      .where('event_work_role_id', '=', slot.id)
      .where('user_id', '=', assignment.user_id)
      .executeTakeFirst();
    if (!inheritedAssignment) {
      throw notFound(`Assignment ${assignmentId} not found in occurrence ${occurrenceId}!`);
    }
    assignmentToDelete = inheritedAssignment.id;
  }
  return unassignUserFromWorkRole(slot.event_series_id, slot.id, assignmentToDelete);
}

// --- Event info slots ---

function serializeInfoSlot(slot: EventInfoSlot): EventInfoSlotResponse {
  return {
    id: slot.id,
    seriesId: slot.event_series_id,
    occurrenceId: slot.event_occurrence_id,
    inheritedFromInfoSlotId: slot.inherited_from_info_slot_id,
    title: slot.title,
    description: slot.description,
    value: slot.value,
    createdAt: slot.created_at.toISOString(),
    updatedAt: slot.updated_at.toISOString(),
  };
}

/**
 * Lists info slots of a series. Without options, only the parent
 * (series-level) slots are returned; with occurrenceStart/occurrenceId the
 * slots visible for that occurrence are returned (mirrors listEventWorkRoles).
 */
export async function listEventInfoSlots(
  seriesId: number,
  options?: {
    occurrenceStart?: Date;
    occurrenceId?: number | null;
    parentOnly?: boolean;
    occurrenceOnly?: boolean;
  },
): Promise<EventInfoSlotResponse[]> {
  logger.trace('eventService.listEventInfoSlots');
  await getSeriesRowOrThrow(seriesId);

  let occurrenceId = options?.occurrenceId ?? null;
  if (occurrenceId === null && options?.occurrenceStart) {
    const occ = await db
      .selectFrom('event_occurrences')
      .select('id')
      .where('event_series_id', '=', seriesId)
      .where('occurrence_start', '=', options.occurrenceStart)
      .executeTakeFirst();
    occurrenceId = occ?.id ?? null;
  }
  const occurrenceRequested =
    options?.occurrenceId !== undefined || options?.occurrenceStart !== undefined;

  let query = db.selectFrom('event_info_slots').selectAll().where('event_series_id', '=', seriesId);
  if (options?.parentOnly || (!occurrenceRequested && !options?.occurrenceOnly)) {
    // Series-level management lists the parent template only.
    query = query.where('event_occurrence_id', 'is', null);
  } else if (options?.occurrenceOnly) {
    query = query.where('event_occurrence_id', '=', occurrenceId ?? -1);
  } else if (occurrenceId !== null) {
    query = query.where(eb =>
      eb.or([eb('event_occurrence_id', 'is', null), eb('event_occurrence_id', '=', occurrenceId)]),
    );
  } else {
    query = query.where('event_occurrence_id', 'is', null);
  }
  const slots = await query.orderBy('id', 'asc').execute();
  return slots.map(serializeInfoSlot);
}

/** Creates a parent (series-level) info slot. Info slots are never created per occurrence. */
export async function createEventInfoSlot(
  seriesId: number,
  data: EventInfoSlotPush,
): Promise<EventInfoSlotResponse> {
  logger.trace('eventService.createEventInfoSlot');
  await getSeriesRowOrThrow(seriesId);
  const slot = await db
    .insertInto('event_info_slots')
    .values({
      event_series_id: seriesId,
      event_occurrence_id: null,
      inherited_from_info_slot_id: null,
      title: data.title,
      description: data.description ?? '',
      value: data.value ?? null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  return serializeInfoSlot(slot);
}

/** Updates a parent (series-level) info slot (title, description, default value). */
export async function updateEventInfoSlot(
  seriesId: number,
  infoSlotId: number,
  data: EventInfoSlotUpdate,
): Promise<EventInfoSlotResponse> {
  logger.trace('eventService.updateEventInfoSlot');
  await getSeriesRowOrThrow(seriesId);
  const slot = await db
    .selectFrom('event_info_slots')
    .selectAll()
    .where('id', '=', infoSlotId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!slot) {
    throw notFound(`Info slot ${infoSlotId} not found in event series ${seriesId}!`);
  }
  const update: Record<string, unknown> = { updated_at: new Date() };
  if (data.title !== undefined) update.title = data.title;
  if (data.description !== undefined) update.description = data.description;
  if (data.value !== undefined) update.value = data.value;
  const updated = await db
    .updateTable('event_info_slots')
    .set(update)
    .where('id', '=', infoSlotId)
    .returningAll()
    .executeTakeFirstOrThrow();
  return serializeInfoSlot(updated);
}

/** Deletes a parent (series-level) info slot. Occurrence-level copies are kept (their inherited reference is set to NULL). */
export async function deleteEventInfoSlot(seriesId: number, infoSlotId: number): Promise<void> {
  logger.trace('eventService.deleteEventInfoSlot');
  await getSeriesRowOrThrow(seriesId);
  const slot = await db
    .selectFrom('event_info_slots')
    .select('id')
    .where('id', '=', infoSlotId)
    .where('event_series_id', '=', seriesId)
    .where('event_occurrence_id', 'is', null)
    .executeTakeFirst();
  if (!slot) {
    throw notFound(`Info slot ${infoSlotId} not found in event series ${seriesId}!`);
  }
  await db.deleteFrom('event_info_slots').where('id', '=', infoSlotId).execute();
}

/** Lists the info slots scoped to a materialized occurrence. */
export async function listOccurrenceInfoSlots(
  occurrenceId: number,
): Promise<EventInfoSlotResponse[]> {
  const occ = await db
    .selectFrom('event_occurrences')
    .select('event_series_id')
    .where('id', '=', occurrenceId)
    .executeTakeFirst();
  if (!occ) throw notFound(`Event occurrence ${occurrenceId} not found!`);
  return listEventInfoSlots(occ.event_series_id, { occurrenceId, occurrenceOnly: true });
}

/**
 * Resolves an info slot referenced by an occurrence-scoped endpoint. When the
 * given ID is a parent (series-level) slot, the occurrence-level copy
 * inherited from it is resolved instead; parent slots are never modified here.
 */
async function getOccurrenceInfoSlotOrThrow(occurrenceId: number, infoSlotId: number) {
  const slot = await db
    .selectFrom('event_info_slots')
    .selectAll()
    .where('id', '=', infoSlotId)
    .where('event_occurrence_id', '=', occurrenceId)
    .executeTakeFirst();
  if (slot) {
    return slot;
  }
  const occurrence = await db
    .selectFrom('event_occurrences')
    .select('event_series_id')
    .where('id', '=', occurrenceId)
    .executeTakeFirst();
  if (!occurrence) {
    throw notFound(`Event occurrence ${occurrenceId} not found!`);
  }
  const inheritedCopy = await db
    .selectFrom('event_info_slots')
    .selectAll()
    .where('event_series_id', '=', occurrence.event_series_id)
    .where('event_occurrence_id', '=', occurrenceId)
    .where('inherited_from_info_slot_id', '=', infoSlotId)
    .executeTakeFirst();
  if (!inheritedCopy) {
    throw notFound(`Info slot ${infoSlotId} not found in occurrence ${occurrenceId}!`);
  }
  return inheritedCopy;
}

/**
 * Sets the filled value of an occurrence's info slot. Only the value may
 * change; info slots cannot be added or deleted per occurrence.
 */
export async function updateOccurrenceInfoSlotValue(
  occurrenceId: number,
  infoSlotId: number,
  value: string | null,
): Promise<EventInfoSlotResponse> {
  logger.trace('eventService.updateOccurrenceInfoSlotValue');
  const slot = await getOccurrenceInfoSlotOrThrow(occurrenceId, infoSlotId);
  const updated = await db
    .updateTable('event_info_slots')
    .set({ value, updated_at: new Date() })
    .where('id', '=', slot.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  return serializeInfoSlot(updated);
}

/**
 * Imports parent (series-level) info slots into a materialized occurrence.
 * Only slots not yet inherited are copied (with the parent value as default);
 * existing occurrence slots are never modified or deleted.
 */
export async function importParentInfoSlots(
  seriesId: number,
  occurrenceId: number,
): Promise<EventInfoSlotResponse[]> {
  logger.trace('eventService.importParentInfoSlots');
  await getSeriesRowOrThrow(seriesId);

  const occ = await db
    .selectFrom('event_occurrences')
    .select('id')
    .where('id', '=', occurrenceId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!occ) {
    throw notFound(`Occurrence ${occurrenceId} not found in event series ${seriesId}!`);
  }

  const parentSlots = await db
    .selectFrom('event_info_slots')
    .select(['id', 'title', 'description', 'value'])
    .where('event_series_id', '=', seriesId)
    .where('event_occurrence_id', 'is', null)
    .where(eb =>
      eb.not(
        eb.exists(
          db
            .selectFrom('event_info_slots as occ_slot')
            .select('occ_slot.id')
            .where('occ_slot.event_occurrence_id', '=', occurrenceId)
            .whereRef('occ_slot.inherited_from_info_slot_id', '=', 'event_info_slots.id' as never),
        ),
      ),
    )
    .execute();

  if (parentSlots.length === 0) return [];

  const inserted = await db
    .insertInto('event_info_slots')
    .values(
      parentSlots.map(s => ({
        event_series_id: seriesId,
        event_occurrence_id: occurrenceId,
        inherited_from_info_slot_id: s.id,
        title: s.title,
        description: s.description,
        value: s.value,
      })),
    )
    .onConflict(oc => oc.doNothing())
    .returningAll()
    .execute();

  return inserted.map(serializeInfoSlot);
}

// --- Occurrence-scoped comments ---

/** Lists comments scoped to the occurrence (plus series-wide ones). */
export async function listOccurrenceComments(
  occurrenceId: number,
): Promise<EventCommentResponse[]> {
  const occ = await db
    .selectFrom('event_occurrences')
    .select(['event_series_id', 'occurrence_start'])
    .where('id', '=', occurrenceId)
    .executeTakeFirst();
  if (!occ) throw notFound(`Event occurrence ${occurrenceId} not found!`);
  return listEventComments(occ.event_series_id, occ.occurrence_start);
}

/** Creates a comment scoped to the occurrence. */
export async function createOccurrenceComment(
  occurrenceId: number,
  userId: string,
  data: EventCommentPush,
): Promise<EventCommentResponse> {
  const occ = await db
    .selectFrom('event_occurrences')
    .select(['event_series_id', 'occurrence_start'])
    .where('id', '=', occurrenceId)
    .executeTakeFirst();
  if (!occ) throw notFound(`Event occurrence ${occurrenceId} not found!`);
  return createEventComment(occ.event_series_id, userId, {
    ...data,
    occurrenceStart: occ.occurrence_start.toISOString(),
  });
}

async function getOccurrenceCommentOrThrow(occurrenceId: number, commentId: number) {
  const comment = await db
    .selectFrom('event_comments')
    .selectAll()
    .where('id', '=', commentId)
    .where('event_occurrence_id', '=', occurrenceId)
    .executeTakeFirst();
  if (!comment) {
    throw notFound(`Comment ${commentId} not found in occurrence ${occurrenceId}!`);
  }
  return comment;
}

/** Updates a comment that belongs to the occurrence (author only). */
export async function updateOccurrenceComment(
  occurrenceId: number,
  commentId: number,
  userId: string,
  data: EventCommentUpdate,
): Promise<EventCommentResponse> {
  const comment = await getOccurrenceCommentOrThrow(occurrenceId, commentId);
  return updateEventComment(comment.event_series_id, commentId, userId, data);
}

/** Deletes a comment that belongs to the occurrence (author only). */
export async function deleteOccurrenceComment(
  occurrenceId: number,
  commentId: number,
  userId: string,
): Promise<void> {
  const comment = await getOccurrenceCommentOrThrow(occurrenceId, commentId);
  return deleteEventComment(comment.event_series_id, commentId, userId);
}

// --- Occurrence exceptions (cancel / reschedule) ---

export interface PaginatedEventExceptions {
  items: EventExceptionResponse[];
  total: number;
  page: number;
  limit: number;
}

export async function listExceptions(
  seriesId: number,
  query?: { page?: number; limit?: number },
): Promise<PaginatedEventExceptions> {
  logger.trace('eventService.listExceptions');
  await getSeriesRowOrThrow(seriesId);
  const page = query?.page ?? 0;
  const limit = query?.limit ?? 50;
  const baseQuery = db
    .selectFrom('event_occurrences')
    .where('event_series_id', '=', seriesId)
    .where(eb => eb.or([eb('is_cancelled', '=', true), eb('override_start', 'is not', null)]));
  const [rows, countRow] = await Promise.all([
    baseQuery
      .selectAll()
      .orderBy('occurrence_start', 'asc')
      .limit(limit)
      .offset(page * limit)
      .execute(),
    baseQuery.select(db.fn.countAll().as('count')).executeTakeFirstOrThrow(),
  ]);
  return {
    items: rows.map(serializeException),
    total: Number(countRow.count),
    page,
    limit,
  };
}

export async function cancelOccurrence(
  seriesId: number,
  occurrenceStart: Date,
  options?: CancelOccurrenceInput,
): Promise<EventExceptionResponse> {
  logger.trace('eventService.cancelOccurrence');
  const series = await getSeriesRowOrThrow(seriesId);
  assertOccurrence(series, occurrenceStart);
  const following = options?.following === true;

  // Materialize the occurrence on write (an exception attaches data to it).
  const occurrenceId = await ensureOccurrenceMaterialized(seriesId, occurrenceStart);

  if (following && series.rrule) {
    // "Cancel this and all following": the series ends just before this
    // occurrence, so no later occurrence is expanded anymore. Exceptions
    // from this occurrence onwards are reset (this occurrence is
    // re-cancelled below).
    const truncatedRrule = truncateRruleString(series, series.rrule, occurrenceStart);
    await db.transaction().execute(async tx => {
      await tx
        .updateTable('event_series')
        .set({ rrule: truncatedRrule, updated_at: new Date() })
        .where('id', '=', seriesId)
        .execute();
      await tx
        .updateTable('event_occurrences')
        .set({
          is_cancelled: false,
          override_start: null,
          override_end: null,
          updated_at: new Date(),
        })
        .where('event_series_id', '=', seriesId)
        .where('occurrence_start', '>=', occurrenceStart)
        .execute();
    });
  }

  const exception = await db
    .insertInto('event_occurrences')
    .values({
      event_series_id: seriesId,
      occurrence_start: occurrenceStart,
      is_cancelled: true,
    })
    .onConflict(oc =>
      oc
        .columns(['event_series_id', 'occurrence_start'])
        .doUpdateSet({ is_cancelled: true, updated_at: new Date() }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();

  // Notify the occurrence's participants and the series' managers (all
  // series participants when the cancellation applies to all following
  // occurrences).
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const recipients = following
    ? [...(await fetchSeriesParticipantIds(seriesId)), ...(await fetchSeriesManagerIds(seriesId))]
    : [
        ...(await fetchOccurrenceParticipantIds(seriesId, occurrenceId)),
        ...(await fetchSeriesManagerIds(seriesId)),
      ];
  await db.transaction().execute(async tx => {
    await notifyUsers(
      tx,
      recipients,
      null,
      following ? 'eventCancelledFollowing' : 'eventCancelled',
      {
        eventTitle: series.title,
        start: occurrenceStart.toISOString(),
      },
      organization.organizationId,
    );
  });

  return serializeException(exception);
}

export async function rescheduleOccurrence(
  seriesId: number,
  occurrenceStart: Date,
  data: RescheduleOccurrenceInput,
): Promise<EventExceptionResponse> {
  logger.trace('eventService.rescheduleOccurrence');
  const series = await getSeriesRowOrThrow(seriesId);
  assertOccurrence(series, occurrenceStart);

  // Materialize the occurrence on write (an exception attaches data to it).
  const occurrenceId = await ensureOccurrenceMaterialized(seriesId, occurrenceStart);

  const start = new Date(data.start);
  const end = data.end
    ? new Date(data.end)
    : new Date(start.getTime() + series.duration_minutes * 60 * 1000);
  if (end.getTime() <= start.getTime()) {
    throw badRequest('Rescheduled end must be after the rescheduled start!');
  }

  const exception = await db
    .insertInto('event_occurrences')
    .values({
      event_series_id: seriesId,
      occurrence_start: occurrenceStart,
      is_cancelled: false,
      override_start: start,
      override_end: end,
    })
    .onConflict(oc =>
      oc.columns(['event_series_id', 'occurrence_start']).doUpdateSet({
        is_cancelled: false,
        override_start: start,
        override_end: end,
        updated_at: new Date(),
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();

  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const recipients = [
    ...(await fetchOccurrenceParticipantIds(seriesId, occurrenceId)),
    ...(await fetchSeriesManagerIds(seriesId)),
  ];
  await db.transaction().execute(async tx => {
    await notifyUsers(
      tx,
      recipients,
      null,
      'eventRescheduled',
      {
        eventTitle: series.title,
        start: occurrenceStart.toISOString(),
        newStart: start.toISOString(),
        newEnd: end.toISOString(),
      },
      organization.organizationId,
    );
  });

  const conflicts = await findOccurrenceBookingConflicts(
    organization.organizationId,
    series,
    occurrenceStart,
    start,
    end,
  );
  return { ...serializeException(exception), conflicts };
}

export async function deleteException(seriesId: number, occurrenceStart: Date): Promise<void> {
  logger.trace('eventService.deleteException');
  await getSeriesRowOrThrow(seriesId);

  // Clear the cancel/reschedule flags but keep the occurrence row (and its
  // attached slots/comments) intact.
  const result = await db
    .updateTable('event_occurrences')
    .set({
      is_cancelled: false,
      override_start: null,
      override_end: null,
      updated_at: new Date(),
    })
    .where('event_series_id', '=', seriesId)
    .where('occurrence_start', '=', occurrenceStart)
    .executeTakeFirst();
  if (Number(result.numUpdatedRows ?? 0n) === 0) {
    throw notFound(
      `No exception for occurrence ${occurrenceStart.toISOString()} in event series ${seriesId}!`,
    );
  }
}

// --- Work role slots ---

/**
 * Lists work role slots of a series. When `occurrenceId` is given, returns
 * only slots scoped to that occurrence; when `parentOnly` is true, returns
 * only series-level (parent template) slots; when `occurrenceStart` is given,
 * resolves it to the occurrence ID and returns parent + occurrence slots.
 */
export async function listEventWorkRoles(
  seriesId: number,
  options?: {
    occurrenceStart?: Date;
    occurrenceId?: number | null;
    parentOnly?: boolean;
    occurrenceOnly?: boolean;
  },
): Promise<EventWorkRoleResponse[]> {
  logger.trace('eventService.listEventWorkRoles');
  await getSeriesRowOrThrow(seriesId);

  // Resolve occurrenceStart to an occurrence ID (lookup only, no insert).
  let occurrenceId = options?.occurrenceId ?? null;
  if (occurrenceId === null && options?.occurrenceStart) {
    const occ = await db
      .selectFrom('event_occurrences')
      .select('id')
      .where('event_series_id', '=', seriesId)
      .where('occurrence_start', '=', options.occurrenceStart)
      .executeTakeFirst();
    occurrenceId = occ?.id ?? null;
  }
  const occurrenceRequested =
    options?.occurrenceId !== undefined || options?.occurrenceStart !== undefined;

  let query = db.selectFrom('event_work_roles').selectAll().where('event_series_id', '=', seriesId);
  if (options?.parentOnly) {
    query = query.where('event_occurrence_id', 'is', null);
  } else if (options?.occurrenceOnly) {
    query = query.where('event_occurrence_id', '=', occurrenceId ?? -1);
  } else if (occurrenceId !== null) {
    // Parent slots + slots scoped to this occurrence.
    query = query.where(eb =>
      eb.or([eb('event_occurrence_id', 'is', null), eb('event_occurrence_id', '=', occurrenceId)]),
    );
  } else if (occurrenceRequested) {
    // An occurrence was requested but is not materialized: only parent
    // (series-level) slots are visible for it, never slots scoped to other
    // occurrences.
    query = query.where('event_occurrence_id', 'is', null);
  }
  const slots = await query.orderBy('id', 'asc').execute();
  return attachAssignments(slots);
}

export async function createEventWorkRole(
  seriesId: number,
  data: EventWorkRolePush,
): Promise<EventWorkRoleResponse> {
  logger.trace('eventService.createEventWorkRole');
  const series = await getSeriesRowOrThrow(seriesId);
  const occurrenceStart = await resolveOccurrenceStart(series, data.occurrenceStart);

  // Materialize the occurrence on write so the slot has a stable instance ID.
  let eventOccurrenceId: number | null = data.occurrenceId ?? null;
  if (occurrenceStart && eventOccurrenceId === null) {
    eventOccurrenceId = await ensureOccurrenceMaterialized(seriesId, occurrenceStart);
  }
  if (data.occurrenceId != null) {
    // Validate the occurrence belongs to this series.
    const occ = await db
      .selectFrom('event_occurrences')
      .select('id')
      .where('id', '=', data.occurrenceId)
      .where('event_series_id', '=', seriesId)
      .executeTakeFirst();
    if (!occ) {
      throw notFound(`Occurrence ${data.occurrenceId} not found in event series ${seriesId}!`);
    }
  }

  // Validate the work role if given; default the title and description from
  // the work role. Work roles are organization-scoped catalog data, so the
  // work role must belong to the same organization as the series.
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  let workRoleName: string | null = null;
  let workRoleDescription: string | null = null;
  if (data.workRoleId != null) {
    const workRole = await db
      .selectFrom('work_roles')
      .select(['id', 'name', 'description'])
      .where('id', '=', data.workRoleId)
      .where('organization_id', '=', organization.organizationId)
      .executeTakeFirst();
    if (!workRole) {
      throw notFound(`Work role ${data.workRoleId} not found in this organization!`);
    }
    workRoleName = workRole.name;
    workRoleDescription = workRole.description;
  }

  const slot = await db
    .insertInto('event_work_roles')
    .values({
      event_series_id: seriesId,
      event_occurrence_id: eventOccurrenceId,
      inherited_from_work_role_id: null,
      title: data.title || workRoleName || 'Slot',
      description: data.description ?? workRoleDescription ?? '',
      is_critical: data.isCritical ?? false,
      work_role_id: data.workRoleId ?? null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return (await attachAssignments([slot]))[0];
}

export async function updateEventWorkRole(
  seriesId: number,
  slotId: number,
  data: EventWorkRoleUpdate,
): Promise<EventWorkRoleResponse> {
  logger.trace('eventService.updateEventWorkRole');
  const series = await getSeriesRowOrThrow(seriesId);

  const slot = await db
    .selectFrom('event_work_roles')
    .selectAll()
    .where('id', '=', slotId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!slot) {
    throw notFound(`Work role slot ${slotId} not found in event series ${seriesId}!`);
  }

  // Validate the work role if given; it must belong to the same organization
  // as the series (work roles are organization-scoped catalog data).
  if (data.workRoleId != null) {
    const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
    const workRole = await db
      .selectFrom('work_roles')
      .select('id')
      .where('id', '=', data.workRoleId)
      .where('organization_id', '=', organization.organizationId)
      .executeTakeFirst();
    if (!workRole) {
      throw notFound(`Work role ${data.workRoleId} not found in this organization!`);
    }
  }

  const update: Record<string, unknown> = { updated_at: new Date() };
  if (data.title !== undefined) update.title = data.title;
  if (data.description !== undefined) update.description = data.description;
  if (data.isCritical !== undefined) update.is_critical = data.isCritical;
  if (data.workRoleId !== undefined) update.work_role_id = data.workRoleId;
  if (data.occurrenceStart !== undefined) {
    update.occurrence_start =
      data.occurrenceStart === null
        ? null
        : await resolveOccurrenceStart(series, data.occurrenceStart);
  }

  const updated = await db
    .updateTable('event_work_roles')
    .set(update)
    .where('id', '=', slotId)
    .returningAll()
    .executeTakeFirstOrThrow();

  return (await attachAssignments([updated]))[0];
}

export async function deleteEventWorkRole(
  seriesId: number,
  slotId: number,
  occurrenceRef?: string,
): Promise<void> {
  logger.trace('eventService.deleteEventWorkRole');
  await getSeriesRowOrThrow(seriesId);

  // When an occurrence ref is given (occurrence page), never delete the
  // parent slot: materialize the occurrence if needed and delete only the
  // occurrence-level copy inherited from this parent slot.
  if (occurrenceRef !== undefined) {
    const { seriesId: refSeriesId, occurrenceStart } = await resolveOccurrenceRef(occurrenceRef);
    if (refSeriesId !== seriesId) {
      throw badRequest('Occurrence does not belong to this event series!');
    }
    const occId = await ensureOccurrenceMaterialized(seriesId, occurrenceStart);
    const result = await db
      .deleteFrom('event_work_roles')
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', '=', occId)
      .where('inherited_from_work_role_id', '=', slotId)
      .executeTakeFirst();
    if (result.numDeletedRows === 0n) {
      // Maybe the occurrence slot was added manually (not inherited): delete
      // the occurrence-level slot with this id if it belongs to the occurrence.
      const slot = await db
        .selectFrom('event_work_roles')
        .select(['id', 'event_occurrence_id'])
        .where('id', '=', slotId)
        .where('event_series_id', '=', seriesId)
        .executeTakeFirst();
      if (slot && slot.event_occurrence_id === occId) {
        await db.deleteFrom('event_work_roles').where('id', '=', slotId).execute();
        return;
      }
      throw notFound(
        `Work role slot ${slotId} has no occurrence-level copy in occurrence ${occurrenceRef}!`,
      );
    }
    return;
  }

  const result = await db
    .deleteFrom('event_work_roles')
    .where('id', '=', slotId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (result.numDeletedRows === 0n) {
    throw notFound(`Work role slot ${slotId} not found in event series ${seriesId}!`);
  }
}

export async function assignUserToWorkRole(
  seriesId: number,
  slotId: number,
  userId: string,
): Promise<EventWorkRoleAssignmentResponse> {
  logger.trace('eventService.assignUserToWorkRole');
  const series = await getSeriesRowOrThrow(seriesId);

  const slot = await db
    .selectFrom('event_work_roles')
    .select(['id', 'event_occurrence_id', 'title', 'work_role_id'])
    .where('id', '=', slotId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!slot) {
    throw notFound(`Work role slot ${slotId} not found in event series ${seriesId}!`);
  }

  const user = await db
    .selectFrom('users')
    .select(['id', 'name'])
    .where('id', '=', userId)
    .executeTakeFirst();
  if (!user) {
    throw notFound(`User ${userId} not found!`);
  }

  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const role = await getSlotRoleName(slot);
  const occurrenceStart = await getSlotOccurrenceStart(slot);

  try {
    return await db.transaction().execute(async tx => {
      const assignment = await tx
        .insertInto('event_work_role_assignments')
        .values({ event_work_role_id: slotId, user_id: userId })
        .returningAll()
        .executeTakeFirstOrThrow();
      // Notify the assigned user about the new assignment.
      await createNotificationInTx(
        tx,
        userId,
        'workRoleAssigned',
        {
          eventTitle: series.title,
          role,
          ...(occurrenceStart ? { start: occurrenceStart.toISOString() } : {}),
        },
        organization.organizationId,
      );
      return {
        id: assignment.id,
        eventWorkRoleId: assignment.event_work_role_id,
        userId: assignment.user_id,
        userName: user.name,
        createdAt: assignment.created_at.toISOString(),
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw badRequest('User is already assigned to this work role slot!');
    }
    throw error;
  }
}

export async function unassignUserFromWorkRole(
  seriesId: number,
  slotId: number,
  assignmentId: number,
): Promise<void> {
  logger.trace('eventService.unassignUserFromWorkRole');
  const series = await getSeriesRowOrThrow(seriesId);

  const assignment = await db
    .selectFrom('event_work_role_assignments')
    .innerJoin(
      'event_work_roles',
      'event_work_roles.id',
      'event_work_role_assignments.event_work_role_id',
    )
    .select([
      'event_work_role_assignments.id',
      'event_work_role_assignments.event_work_role_id',
      'event_work_role_assignments.user_id',
      'event_work_roles.event_series_id',
      'event_work_roles.title',
      'event_work_roles.work_role_id',
      'event_work_roles.event_occurrence_id',
    ])
    .where('event_work_role_assignments.id', '=', assignmentId)
    .executeTakeFirst();
  if (
    !assignment ||
    assignment.event_work_role_id !== slotId ||
    assignment.event_series_id !== seriesId
  ) {
    throw notFound(`Assignment ${assignmentId} not found in event series ${seriesId}!`);
  }

  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const role = await getSlotRoleName(assignment);
  const occurrenceStart = await getSlotOccurrenceStart(assignment);

  await db.transaction().execute(async tx => {
    await tx.deleteFrom('event_work_role_assignments').where('id', '=', assignmentId).execute();
    // Notify the removed user about the unassignment.
    await createNotificationInTx(
      tx,
      assignment.user_id,
      'workRoleUnassigned',
      {
        eventTitle: series.title,
        role,
        ...(occurrenceStart ? { start: occurrenceStart.toISOString() } : {}),
      },
      organization.organizationId,
    );
  });
}

// --- Assignment candidates ---

/** A required certification the candidate does not hold, or holds only expired. */
export interface MissingCertification {
  certificationId: number;
  name: string;
  /**
   * Expiry date (YYYY-MM-DD) when the user holds the certification but it has
   * expired; null when the user does not hold it at all.
   */
  expiredDate: string | null;
}

/** A user listed as an assignment candidate for a work role slot. */
export interface AssignmentCandidate {
  id: string;
  name: string;
  /** True when the user has an absence overlapping the requested range. */
  hasAbsence: boolean;
  /** True when the user declared the slot's work role (`user_work_roles`). */
  hasWorkRole: boolean;
  /** The `is_qualified` flag of the user's declared work role (false when not declared). */
  isQualified: boolean;
  /** Required certifications of the slot's work role the user is missing or holds expired. */
  missingCertifications: MissingCertification[];
  /** Assignments of the user overlapping the requested range (0 when no range given). */
  assignmentCount: number;
  /** Workload hours of the user overlapping the requested range (0 when no range given). */
  workloadHours: number;
}

/**
 * Lists all users as assignment candidates for a work role slot, enriched with
 * the flags computed against the slot's `work_role_id`: whether the user
 * declared the role (`hasWorkRole`), their qualification (`isQualified`) and
 * the required certifications of the role the user is missing or holds only
 * expired (`missingCertifications`). A certification is expired when its
 * `valid_until_date` is before today (the expiry day itself is still valid; a
 * null date never expires). When both `start` and `end` are given, candidates
 * with an overlapping absence are flagged `hasAbsence`. Slots without a linked
 * work role return neutral flags for everyone. The slot may be a parent
 * (series-level) or occurrence-level slot; both belong to the series.
 * @param seriesId - The series ID.
 * @param slotId - The work role slot ID.
 * @param query - Optional occurrence range for the absence flags.
 * @returns The candidates, sorted by name.
 */
export async function getAssignmentCandidates(
  seriesId: number,
  slotId: number,
  query: { start?: string; end?: string } = {},
): Promise<AssignmentCandidate[]> {
  logger.trace('eventService.getAssignmentCandidates');
  const series = await getSeriesRowOrThrow(seriesId);

  const slot = await db
    .selectFrom('event_work_roles')
    .select(['id', 'work_role_id'])
    .where('id', '=', slotId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!slot) {
    throw notFound(`Work role slot ${slotId} not found in event series ${seriesId}!`);
  }

  const users = await db
    .selectFrom('users')
    .select(['id', 'name'])
    .orderBy('name', 'asc')
    .execute();

  let absentIds = new Set<string>();
  let workloadByUser = new Map<string, WorkloadSummary>();
  if (query.start && query.end) {
    absentIds = await usersWithAbsenceInRange(
      users.map(user => user.id),
      new Date(query.start),
      new Date(query.end),
    );
    workloadByUser = await computeWorkloadInRange(new Date(query.start), new Date(query.end));
  }

  const workRoleId = slot.work_role_id;
  if (workRoleId === null) {
    return users.map(user => ({
      id: user.id,
      name: user.name,
      hasAbsence: absentIds.has(user.id),
      hasWorkRole: false,
      isQualified: false,
      missingCertifications: [],
      assignmentCount: workloadByUser.get(user.id)?.assignmentCount ?? 0,
      workloadHours: workloadByUser.get(user.id)?.hours ?? 0,
    }));
  }

  // The work role must belong to the same organization as the series (work
  // roles are organization-scoped catalog data).
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const workRole = await db
    .selectFrom('work_roles')
    .select('id')
    .where('id', '=', workRoleId)
    .where('organization_id', '=', organization.organizationId)
    .executeTakeFirst();
  if (!workRole) {
    throw notFound(`Work role ${workRoleId} not found in this organization!`);
  }

  // Certifications required for the work role.
  const requiredCerts = await db
    .selectFrom('certification_work_roles')
    .innerJoin('certifications', 'certifications.id', 'certification_work_roles.certification_id')
    .select(['certifications.id', 'certifications.name'])
    .where('certification_work_roles.work_role_id', '=', workRoleId)
    .orderBy('certifications.name', 'asc')
    .execute();

  // Users who declared the work role, with their qualification flag.
  const userRoles = await db
    .selectFrom('user_work_roles')
    .select(['user_id', 'is_qualified'])
    .where('work_role_id', '=', workRoleId)
    .execute();
  const qualificationByUser = new Map(userRoles.map(row => [row.user_id, row.is_qualified]));

  // The users' held certifications for the required certification IDs.
  const requiredCertIds = requiredCerts.map(cert => cert.id);
  const heldCerts =
    requiredCertIds.length > 0
      ? await db
          .selectFrom('user_certifications')
          .select(['user_id', 'certification_id', 'valid_until_date'])
          .where('certification_id', 'in', requiredCertIds)
          .execute()
      : [];
  // userId -> certificationId -> expiry date (null = no expiry).
  const heldByUser = new Map<string, Map<number, Date | null>>();
  for (const row of heldCerts) {
    let byCert = heldByUser.get(row.user_id);
    if (!byCert) {
      byCert = new Map();
      heldByUser.set(row.user_id, byCert);
    }
    byCert.set(row.certification_id, row.valid_until_date);
  }

  // The expiry day itself is still valid: a certification is expired only
  // when valid_until_date is before the start of today (UTC).
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  return users.map(user => {
    const hasWorkRole = qualificationByUser.has(user.id);
    const missingCertifications: MissingCertification[] = [];
    if (requiredCerts.length > 0) {
      const held = heldByUser.get(user.id);
      for (const cert of requiredCerts) {
        const expiry = held?.get(cert.id);
        if (expiry === undefined) {
          missingCertifications.push({
            certificationId: cert.id,
            name: cert.name,
            expiredDate: null,
          });
        } else if (expiry !== null && expiry.getTime() < todayStart.getTime()) {
          missingCertifications.push({
            certificationId: cert.id,
            name: cert.name,
            expiredDate: expiry.toISOString().slice(0, 10),
          });
        }
      }
    }
    return {
      id: user.id,
      name: user.name,
      hasAbsence: absentIds.has(user.id),
      hasWorkRole,
      isQualified: qualificationByUser.get(user.id) ?? false,
      missingCertifications,
      assignmentCount: workloadByUser.get(user.id)?.assignmentCount ?? 0,
      workloadHours: workloadByUser.get(user.id)?.hours ?? 0,
    };
  });
}

// --- Workload in a range (staffing view, availability, candidate sorting) ---

export interface WorkloadAssignment {
  seriesId: number;
  /** Effective start of the occurrence (reschedule override applied). */
  start: Date;
  durationMinutes: number;
  isCritical: boolean;
}

export interface WorkloadSummary {
  assignmentCount: number;
  hours: number;
  criticalAssignmentCount: number;
  assignments: WorkloadAssignment[];
}

export interface SeriesScopeFilter {
  siteId?: string;
  roomId?: string;
  teamId?: string;
}

/**
 * Computes, per user, the work role assignments whose effective occurrence
 * overlaps [rangeStart, rangeEnd]. A series-wide (parent) slot assignment
 * counts once per overlapping occurrence of the series; an occurrence-level
 * slot counts once when its (possibly rescheduled) occurrence overlaps.
 * Cancelled occurrences never count.
 */
export async function computeWorkloadInRange(
  rangeStart: Date,
  rangeEnd: Date,
  options?: { userIds?: string[]; seriesFilter?: SeriesScopeFilter },
): Promise<Map<string, WorkloadSummary>> {
  validateRange(rangeStart, rangeEnd);
  let query = db
    .selectFrom('event_work_role_assignments as a')
    .innerJoin('event_work_roles as w', 'w.id', 'a.event_work_role_id')
    .innerJoin('event_series as s', 's.id', 'w.event_series_id')
    .leftJoin('event_occurrences as o', 'o.id', 'w.event_occurrence_id')
    .select([
      'a.user_id',
      'w.event_occurrence_id',
      'w.is_critical',
      'w.event_series_id',
      's.start',
      's.duration_minutes',
      's.rrule',
      's.timezone',
      's.site_id',
      's.room_id',
      'o.occurrence_start',
      'o.override_start',
      'o.is_cancelled',
    ]);
  if (options?.userIds && options.userIds.length > 0) {
    query = query.where('a.user_id', 'in', options.userIds);
  }
  const filter = options?.seriesFilter;
  if (filter?.siteId) query = query.where('s.site_id', '=', filter.siteId);
  if (filter?.roomId) query = query.where('s.room_id', '=', filter.roomId);
  if (filter?.teamId) {
    query = query
      .innerJoin('event_series_teams as est', 'est.event_series_id', 's.id')
      .where('est.team_id', '=', filter.teamId);
  }
  const rows = await query.execute();

  // Expand the involved series once each; expandOccurrences already keeps
  // only range-overlapping, non-cancelled occurrences.
  const seriesById = new Map<number, EventSeries>();
  for (const row of rows) {
    if (!seriesById.has(row.event_series_id)) {
      seriesById.set(row.event_series_id, row as unknown as EventSeries);
    }
  }
  const exceptionsBySeries = await fetchExceptionRules([...seriesById.keys()]);
  const expandedBySeries = new Map<number, ExpandedOccurrence[]>();
  for (const [id, series] of seriesById) {
    const exceptions = exceptionsBySeries.get(id) ?? [];
    expandedBySeries.set(id, expandOccurrences(toRule(series), exceptions, rangeStart, rangeEnd));
  }

  const result = new Map<string, WorkloadSummary>();
  const empty = (): WorkloadSummary => ({
    assignmentCount: 0,
    hours: 0,
    criticalAssignmentCount: 0,
    assignments: [],
  });
  for (const row of rows) {
    const summary = result.get(row.user_id) ?? empty();
    result.set(row.user_id, summary);
    if (row.event_occurrence_id === null) {
      // Parent slot: one assignment per overlapping occurrence of the series.
      for (const occ of expandedBySeries.get(row.event_series_id) ?? []) {
        summary.assignmentCount += 1;
        summary.hours += row.duration_minutes / 60;
        if (row.is_critical) summary.criticalAssignmentCount += 1;
        summary.assignments.push({
          seriesId: row.event_series_id,
          start: occ.start,
          durationMinutes: row.duration_minutes,
          isCritical: row.is_critical,
        });
      }
    } else {
      // Occurrence-level slot: counts when its effective occurrence overlaps.
      if (row.is_cancelled) continue;
      const start = row.override_start ?? row.occurrence_start;
      if (!start) continue;
      const end = new Date(start.getTime() + row.duration_minutes * 60 * 1000);
      if (end.getTime() > rangeStart.getTime() && start.getTime() < rangeEnd.getTime()) {
        summary.assignmentCount += 1;
        summary.hours += row.duration_minutes / 60;
        if (row.is_critical) summary.criticalAssignmentCount += 1;
        summary.assignments.push({
          seriesId: row.event_series_id,
          start,
          durationMinutes: row.duration_minutes,
          isCritical: row.is_critical,
        });
      }
    }
  }
  return result;
}

/** Per-user staffing workload for an organization over a range, with weekly buckets. */
export interface StaffingWorkloadItem {
  userId: string;
  name: string;
  assignmentCount: number;
  hours: number;
  criticalAssignmentCount: number;
  hasAbsence: boolean;
  /** Weekly buckets (Monday week starts) covering the range; counts/hours per bucket. */
  weeks: { start: string; count: number; hours: number }[];
}

export async function getStaffingWorkload(
  organizationId: string,
  rangeStart: Date,
  rangeEnd: Date,
  seriesFilter?: SeriesScopeFilter,
): Promise<StaffingWorkloadItem[]> {
  logger.trace('eventService.getStaffingWorkload');
  validateRange(rangeStart, rangeEnd);
  const org = await db
    .selectFrom('organizations')
    .select('id')
    .where('id', '=', organizationId)
    .executeTakeFirst();
  if (!org) throw notFound(`Organization ${organizationId} not found!`);

  const members = await db
    .selectFrom('user_organizations as uo')
    .innerJoin('users as u', 'u.id', 'uo.user_id')
    .select(['u.id', 'u.name'])
    .where('uo.organization_id', '=', organizationId)
    .orderBy('u.name', 'asc')
    .execute();

  const userIds = members.map(m => m.id);
  const workload = await computeWorkloadInRange(rangeStart, rangeEnd, {
    userIds,
    seriesFilter,
  });
  const absentIds = await usersWithAbsenceInRange(userIds, rangeStart, rangeEnd);

  // Weekly buckets (Monday starts) covering the range. Use addWeeks so the
  // buckets stay on local week boundaries across DST changes.
  const weekStarts: Date[] = [];
  let cursor = startOfWeek(rangeStart, { weekStartsOn: 1 });
  while (cursor.getTime() < rangeEnd.getTime()) {
    weekStarts.push(new Date(cursor));
    cursor = addWeeks(cursor, 1);
  }

  return members.map(member => {
    const summary = workload.get(member.id);
    const weeks = weekStarts.map(ws => ({ start: ws, count: 0, hours: 0 }));
    for (const assignment of summary?.assignments ?? []) {
      const bucket = startOfWeek(assignment.start, { weekStartsOn: 1 });
      const idx = weekStarts.findIndex(ws => ws.getTime() === bucket.getTime());
      if (idx >= 0) {
        weeks[idx].count += 1;
        weeks[idx].hours += assignment.durationMinutes / 60;
      }
    }
    return {
      userId: member.id,
      name: member.name,
      assignmentCount: summary?.assignmentCount ?? 0,
      hours: summary?.hours ?? 0,
      criticalAssignmentCount: summary?.criticalAssignmentCount ?? 0,
      hasAbsence: absentIds.has(member.id),
      weeks: weeks.map(w => ({ start: w.start.toISOString(), count: w.count, hours: w.hours })),
    };
  });
}

// --- Bulk assignment across occurrences ---

export interface BulkAssignmentResult {
  occurrenceStart: string;
  occurrenceId: number;
  status: 'assigned' | 'already-assigned';
}

/**
 * Assigns a user to the same (parent) slot across multiple occurrences of a
 * series in one call. Each occurrence is materialized on demand and the user
 * is assigned to the occurrence-level slot inherited from the parent slot;
 * the parent slot itself is never modified.
 */
export async function assignUserToWorkRoleBulk(
  seriesId: number,
  slotId: number,
  userId: string,
  occurrenceStarts: string[],
): Promise<BulkAssignmentResult[]> {
  logger.trace('eventService.assignUserToWorkRoleBulk');
  const series = await getSeriesRowOrThrow(seriesId);
  const slot = await db
    .selectFrom('event_work_roles')
    .select(['id', 'event_series_id', 'title', 'work_role_id'])
    .where('id', '=', slotId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!slot) {
    throw notFound(`Work role slot ${slotId} not found in event series ${seriesId}!`);
  }
  const user = await db
    .selectFrom('users')
    .select('id')
    .where('id', '=', userId)
    .executeTakeFirst();
  if (!user) throw notFound(`User ${userId} not found!`);

  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const role = await getSlotRoleName(slot);

  const results: BulkAssignmentResult[] = [];
  for (const startStr of occurrenceStarts) {
    const occurrenceStart = new Date(startStr);
    if (Number.isNaN(occurrenceStart.getTime())) {
      throw badRequest(`Invalid occurrence start: ${startStr}`);
    }
    assertOccurrence(series, occurrenceStart);
    const occurrenceId = await ensureOccurrenceMaterialized(seriesId, occurrenceStart);
    // Resolve the occurrence-level copy inherited from the parent slot.
    const copy = await db
      .selectFrom('event_work_roles')
      .select('id')
      .where('event_series_id', '=', seriesId)
      .where('event_occurrence_id', '=', occurrenceId)
      .where('inherited_from_work_role_id', '=', slotId)
      .executeTakeFirst();
    const targetSlotId = copy?.id ?? slotId;
    const existing = await db
      .selectFrom('event_work_role_assignments')
      .select('id')
      .where('event_work_role_id', '=', targetSlotId)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    if (existing) {
      results.push({
        occurrenceStart: occurrenceStart.toISOString(),
        occurrenceId,
        status: 'already-assigned',
      });
      continue;
    }
    await db.transaction().execute(async tx => {
      await tx
        .insertInto('event_work_role_assignments')
        .values({ event_work_role_id: targetSlotId, user_id: userId })
        .execute();
      // Notify the assigned user once per occurrence.
      await createNotificationInTx(
        tx,
        userId,
        'workRoleAssigned',
        { eventTitle: series.title, role, start: occurrenceStart.toISOString() },
        organization.organizationId,
      );
    });
    results.push({
      occurrenceStart: occurrenceStart.toISOString(),
      occurrenceId,
      status: 'assigned',
    });
  }
  return results;
}

// --- Work role slots: import from parent ---

/**
 * Imports parent (series-level) slots into a materialized occurrence. Only
 * slots whose ID is not already referenced by an occurrence slot's
 * `inherited_from_work_role_id` are copied. Existing occurrence slots are never
 * modified or deleted.
 * @param seriesId - The series ID.
 * @param occurrenceId - The occurrence ID.
 * @param occurrenceStart - The occurrence start (stamped on inherited slots).
 * @returns The newly imported slots.
 */
export async function importParentSlots(
  seriesId: number,
  occurrenceId: number,
  _occurrenceStart?: Date,
): Promise<EventWorkRoleResponse[]> {
  logger.trace('eventService.importParentSlots');
  await getSeriesRowOrThrow(seriesId);

  const occ = await db
    .selectFrom('event_occurrences')
    .select(['id', 'occurrence_start'])
    .where('id', '=', occurrenceId)
    .where('event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!occ) {
    throw notFound(`Occurrence ${occurrenceId} not found in event series ${seriesId}!`);
  }

  // Parent slots not yet inherited.
  const parentSlots = await db
    .selectFrom('event_work_roles')
    .select(['id', 'title', 'description', 'is_critical', 'work_role_id'])
    .where('event_series_id', '=', seriesId)
    .where('event_occurrence_id', 'is', null)
    .where(eb =>
      eb.not(
        eb.exists(
          db
            .selectFrom('event_work_roles as occ_slot')
            .select('occ_slot.id')
            .where('occ_slot.event_occurrence_id', '=', occurrenceId)
            .whereRef('occ_slot.inherited_from_work_role_id', '=', 'event_work_roles.id' as never),
        ),
      ),
    )
    .execute();

  if (parentSlots.length === 0) return [];

  const inserted = await db
    .insertInto('event_work_roles')
    .values(
      parentSlots.map(s => ({
        event_series_id: seriesId,
        event_occurrence_id: occurrenceId,
        inherited_from_work_role_id: s.id,
        title: s.title,
        description: s.description,
        is_critical: s.is_critical,
        work_role_id: s.work_role_id,
      })),
    )
    .onConflict(oc => oc.doNothing())
    .returningAll()
    .execute();

  return attachAssignments(inserted);
}

/**
 * Computes the readiness of an event occurrence based on its work role slots
 * and current assignments. Uses occurrence-level slots when the occurrence is
 * materialized, otherwise parent (series-level) slots. Each critical slot
 * must have at least one assignee; roles are grouped by work role for display.
 * @param seriesId - The series ID.
 * @param occurrenceStart - The occurrence start.
 * @returns The readiness summary.
 */
export async function computeReadiness(
  seriesId: number,
  occurrenceStart: Date,
): Promise<EventReadiness> {
  logger.trace('eventService.computeReadiness');

  // Determine the occurrence ID (if materialized).
  const occRow = await db
    .selectFrom('event_occurrences')
    .select('id')
    .where('event_series_id', '=', seriesId)
    .where('occurrence_start', '=', occurrenceStart)
    .executeTakeFirst();
  const occurrenceId = occRow?.id ?? null;

  // Load slots: occurrence-level if materialized, else parent-level.
  let slotRows = await db
    .selectFrom('event_work_roles')
    .leftJoin('work_roles', 'work_roles.id', 'event_work_roles.work_role_id')
    .select([
      'event_work_roles.id',
      'event_work_roles.title',
      'event_work_roles.work_role_id',
      'event_work_roles.is_critical',
      'work_roles.name as work_role_name',
    ])
    .where('event_work_roles.event_series_id', '=', seriesId)
    .where('event_work_roles.event_occurrence_id', '=', occurrenceId ?? -1)
    .execute();
  if (slotRows.length === 0) {
    slotRows = await db
      .selectFrom('event_work_roles')
      .leftJoin('work_roles', 'work_roles.id', 'event_work_roles.work_role_id')
      .select([
        'event_work_roles.id',
        'event_work_roles.title',
        'event_work_roles.work_role_id',
        'event_work_roles.is_critical',
        'work_roles.name as work_role_name',
      ])
      .where('event_work_roles.event_series_id', '=', seriesId)
      .where('event_work_roles.event_occurrence_id', 'is', null)
      .execute();
  }

  if (slotRows.length === 0) {
    return { roles: [], isReady: true, unfilledCriticalCount: 0 };
  }

  // Count assignments per slot.
  const slotIds = slotRows.map(s => s.id);
  const assignmentCounts = new Map<number, number>();
  const rows = await db
    .selectFrom('event_work_role_assignments')
    .select(['event_work_role_id', db.fn.countAll().as('count')])
    .where('event_work_role_id', 'in', slotIds)
    .groupBy('event_work_role_id')
    .execute();
  for (const row of rows) {
    assignmentCounts.set(row.event_work_role_id, Number(row.count));
  }

  // Group by work role for display; each slot counts as one required person.
  const byRole = new Map<string, RoleReadiness>();
  let unfilledCriticalCount = 0;
  for (const slot of slotRows) {
    const key = slot.work_role_id !== null ? String(slot.work_role_id) : `adhoc:${slot.id}`;
    const name = slot.work_role_name ?? slot.title ?? 'Slot';
    let entry = byRole.get(key);
    if (!entry) {
      entry = {
        workRoleId: slot.work_role_id,
        workRoleName: name,
        required: 0,
        filled: 0,
        isCritical: slot.is_critical,
        isUnfilled: false,
      };
      byRole.set(key, entry);
    }
    entry.required += 1;
    const filled = (assignmentCounts.get(slot.id) ?? 0) > 0;
    if (filled) entry.filled += 1;
    if (slot.is_critical && !filled) {
      entry.isUnfilled = true;
      unfilledCriticalCount += 1;
    }
    if (slot.is_critical) entry.isCritical = true;
  }

  return {
    roles: [...byRole.values()],
    isReady: unfilledCriticalCount === 0,
    unfilledCriticalCount,
  };
}

/** An upcoming occurrence that still has unfilled critical slots. */
export interface UnfilledCriticalOccurrence {
  seriesId: number;
  title: string;
  organizationId: string;
  /** Original occurrence start (stable identity of the occurrence). */
  occurrenceStart: Date;
  /** Effective start (after reschedule overrides). */
  start: Date;
  /** Display names of the unfilled critical slots. */
  roles: string[];
}

/**
 * Finds the occurrences of all visible series in [rangeStart, rangeEnd) that
 * still have unfilled critical slots, for the coordinator alert job. Cancelled
 * occurrences are skipped by the expansion. Slot selection mirrors
 * computeReadiness: occurrence-level slots when the occurrence is
 * materialized, otherwise the parent (series-level) slots.
 * @param rangeStart - Start of the look-ahead window.
 * @param rangeEnd - End of the look-ahead window.
 * @returns The occurrences with unfilled critical slots, sorted by start.
 */
export async function findUnfilledCriticalOccurrences(
  rangeStart: Date,
  rangeEnd: Date,
): Promise<UnfilledCriticalOccurrence[]> {
  logger.trace('eventService.findUnfilledCriticalOccurrences');
  const seriesRows = await db
    .selectFrom('event_series')
    .selectAll()
    .where('is_visible', '=', true)
    .execute();
  if (seriesRows.length === 0) return [];
  const seriesIds = seriesRows.map(s => s.id);
  const exceptionsBySeries = await fetchExceptionRules(seriesIds);
  const calendarOrgs = await getCalendarOrganizations(seriesRows.map(s => s.calendar_id));

  // All slots of these series with their work role names, plus assignment counts.
  const slotRows = await db
    .selectFrom('event_work_roles')
    .leftJoin('work_roles', 'work_roles.id', 'event_work_roles.work_role_id')
    .select([
      'event_work_roles.id',
      'event_work_roles.event_series_id',
      'event_work_roles.event_occurrence_id',
      'event_work_roles.title',
      'event_work_roles.is_critical',
      'work_roles.name as work_role_name',
    ])
    .where('event_work_roles.event_series_id', 'in', seriesIds)
    .execute();
  const assignmentCounts = new Map<number, number>();
  const slotIds = slotRows.map(s => s.id);
  if (slotIds.length > 0) {
    const countRows = await db
      .selectFrom('event_work_role_assignments')
      .select(['event_work_role_id', db.fn.countAll().as('count')])
      .where('event_work_role_id', 'in', slotIds)
      .groupBy('event_work_role_id')
      .execute();
    for (const row of countRows) {
      assignmentCounts.set(row.event_work_role_id, Number(row.count));
    }
  }

  const result: UnfilledCriticalOccurrence[] = [];
  for (const series of seriesRows) {
    const organization = calendarOrgs.get(series.calendar_id);
    if (!organization) continue;
    const occurrences = expandOccurrences(
      toRule(series),
      exceptionsBySeries.get(series.id) ?? [],
      rangeStart,
      rangeEnd,
    );
    if (occurrences.length === 0) continue;
    const occurrenceIds = await lookupOccurrenceIds(
      occurrences.map(o => ({ seriesId: series.id, occurrenceStart: o.occurrenceStart })),
    );
    for (const occurrence of occurrences) {
      const occurrenceId =
        occurrenceIds.get(`${series.id}:${occurrence.occurrenceStart.toISOString()}`) ?? null;
      let visible = slotRows.filter(
        s => s.event_series_id === series.id && s.event_occurrence_id === occurrenceId,
      );
      if (visible.length === 0) {
        visible = slotRows.filter(
          s => s.event_series_id === series.id && s.event_occurrence_id === null,
        );
      }
      const unfilled = visible.filter(
        s => s.is_critical && (assignmentCounts.get(s.id) ?? 0) === 0,
      );
      if (unfilled.length === 0) continue;
      result.push({
        seriesId: series.id,
        title: series.title,
        organizationId: organization.organizationId,
        occurrenceStart: occurrence.occurrenceStart,
        start: occurrence.start,
        roles: unfilled.map(s => s.work_role_name ?? s.title),
      });
    }
  }
  result.sort((a, b) => a.start.getTime() - b.start.getTime());
  return result;
}

// --- Comments ---

const commentSelect = [
  'event_comments.id',
  'event_comments.event_series_id',
  'event_comments.event_occurrence_id',
  'event_comments.user_id',
  'event_comments.body',
  'event_comments.created_at',
  'event_comments.updated_at',
  'users.name as user_name',
] as const;

export async function listEventComments(
  seriesId: number,
  occurrenceStart?: Date,
): Promise<EventCommentResponse[]> {
  logger.trace('eventService.listEventComments');
  await getSeriesRowOrThrow(seriesId);

  let query = db
    .selectFrom('event_comments')
    .innerJoin('users', 'users.id', 'event_comments.user_id')
    .select(commentSelect)
    .where('event_comments.event_series_id', '=', seriesId);
  if (occurrenceStart) {
    const occ = await db
      .selectFrom('event_occurrences')
      .select('id')
      .where('event_series_id', '=', seriesId)
      .where('occurrence_start', '=', occurrenceStart)
      .executeTakeFirst();
    const occId = occ?.id ?? -1;
    query = query.where(eb =>
      eb.or([
        eb('event_comments.event_occurrence_id', 'is', null),
        eb('event_comments.event_occurrence_id', '=', occId),
      ]),
    );
  }
  const rows = await query.orderBy('event_comments.id', 'asc').execute();
  return rows.map(serializeComment);
}

export async function createEventComment(
  seriesId: number,
  userId: string,
  data: EventCommentPush,
): Promise<EventCommentResponse> {
  logger.trace('eventService.createEventComment');
  const series = await getSeriesRowOrThrow(seriesId);
  const occurrenceStart = await resolveOccurrenceStart(series, data.occurrenceStart);

  // Materialize the occurrence on write.
  let eventOccurrenceId: number | null = null;
  if (occurrenceStart) {
    eventOccurrenceId = await ensureOccurrenceMaterialized(seriesId, occurrenceStart);
  }

  const user = await db
    .selectFrom('users')
    .select('name')
    .where('id', '=', userId)
    .executeTakeFirst();
  if (!user) {
    throw notFound(`User ${userId} not found!`);
  }

  // Notify the participants of the commented occurrence (or of the whole
  // series for a series-wide comment) and the series' managers, except the
  // comment author.
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const participants = eventOccurrenceId
    ? await fetchOccurrenceParticipantIds(seriesId, eventOccurrenceId)
    : await fetchSeriesParticipantIds(seriesId);
  const recipients = [...participants, ...(await fetchSeriesManagerIds(seriesId))];
  const commentParams = {
    eventTitle: series.title,
    ...(occurrenceStart ? { start: occurrenceStart.toISOString() } : {}),
  };

  const comment = await db.transaction().execute(async tx => {
    const inserted = await tx
      .insertInto('event_comments')
      .values({
        event_series_id: seriesId,
        event_occurrence_id: eventOccurrenceId,
        user_id: userId,
        body: data.body,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await notifyUsers(
      tx,
      recipients,
      userId,
      'newEventComment',
      commentParams,
      organization.organizationId,
    );
    return inserted;
  });

  return serializeComment({ ...comment, user_name: user.name });
}

async function getCommentOrThrow(seriesId: number, commentId: number): Promise<EventCommentRow> {
  const comment = await db
    .selectFrom('event_comments')
    .innerJoin('users', 'users.id', 'event_comments.user_id')
    .select(commentSelect)
    .where('event_comments.id', '=', commentId)
    .where('event_comments.event_series_id', '=', seriesId)
    .executeTakeFirst();
  if (!comment) {
    throw notFound(`Comment ${commentId} not found in event series ${seriesId}!`);
  }
  return comment;
}

export async function updateEventComment(
  seriesId: number,
  commentId: number,
  userId: string,
  data: EventCommentUpdate,
): Promise<EventCommentResponse> {
  logger.trace('eventService.updateEventComment');
  const comment = await getCommentOrThrow(seriesId, commentId);
  if (comment.user_id !== userId) {
    throw forbidden('Only the comment author can edit this comment!');
  }

  const updated = await db
    .updateTable('event_comments')
    .set({ body: data.body, updated_at: new Date() })
    .where('id', '=', commentId)
    .returningAll()
    .executeTakeFirstOrThrow();

  return serializeComment({ ...updated, user_name: comment.user_name });
}

export async function deleteEventComment(
  seriesId: number,
  commentId: number,
  userId: string,
): Promise<void> {
  logger.trace('eventService.deleteEventComment');
  const comment = await getCommentOrThrow(seriesId, commentId);
  if (comment.user_id !== userId) {
    throw forbidden('Only the comment author can delete this comment!');
  }

  await db.deleteFrom('event_comments').where('id', '=', commentId).execute();
}
// --- Event series management (site/room, teams, paginated listing) ---

export interface EventSeriesTeamResponse {
  id: string;
  name: string;
}

export interface EventSeriesManagementResponse extends EventSeriesResponse {
  organizationId: string;
  organizationName: string;
  siteName: string | null;
  roomName: string | null;
  teams: EventSeriesTeamResponse[];
  /** Title of the series this one was split from, for the continuation badge. */
  splitFromTitle: string | null;
}

export interface PaginatedEventSeries {
  items: EventSeriesManagementResponse[];
  total: number;
  page: number;
  limit: number;
}

async function getSiteNames(siteIds: (string | null)[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const ids = [...new Set(siteIds.filter((id): id is string => id !== null))];
  if (ids.length === 0) return result;
  const rows = await db.selectFrom('sites').select(['id', 'name']).where('id', 'in', ids).execute();
  for (const row of rows) {
    result.set(row.id, row.name);
  }
  return result;
}

async function getRoomNames(roomIds: (string | null)[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const ids = [...new Set(roomIds.filter((id): id is string => id !== null))];
  if (ids.length === 0) return result;
  const rows = await db.selectFrom('rooms').select(['id', 'name']).where('id', 'in', ids).execute();
  for (const row of rows) {
    result.set(row.id, row.name);
  }
  return result;
}

async function getSeriesTeamsMap(
  seriesIds: number[],
): Promise<Map<number, EventSeriesTeamResponse[]>> {
  const result = new Map<number, EventSeriesTeamResponse[]>();
  if (seriesIds.length === 0) return result;
  const rows = await db
    .selectFrom('event_series_teams')
    .innerJoin('teams', 'teams.id', 'event_series_teams.team_id')
    .select([
      'event_series_teams.event_series_id',
      'teams.id as team_id',
      'teams.name as team_name',
    ])
    .where('event_series_teams.event_series_id', 'in', seriesIds)
    .orderBy('teams.name', 'asc')
    .execute();
  for (const row of rows) {
    const list = result.get(row.event_series_id) ?? [];
    list.push({ id: row.team_id, name: row.team_name });
    result.set(row.event_series_id, list);
  }
  return result;
}

/** Maps series IDs to their titles (used for the split-from continuation badge). */
async function getSeriesTitlesMap(seriesIds: (number | null)[]): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  const ids = [...new Set(seriesIds.filter((id): id is number => id !== null))];
  if (ids.length === 0) return result;
  const rows = await db
    .selectFrom('event_series')
    .select(['id', 'title'])
    .where('id', 'in', ids)
    .execute();
  for (const row of rows) {
    result.set(row.id, row.title);
  }
  return result;
}

function serializeSeriesManagement(
  series: EventSeries,
  organization: CalendarOrganization,
  siteName: string | null,
  roomName: string | null,
  teams: EventSeriesTeamResponse[],
  splitFromTitle: string | null,
  conflicts?: BookingConflict[],
): EventSeriesManagementResponse {
  return {
    ...serializeSeries(series, conflicts),
    organizationId: organization.organizationId,
    organizationName: organization.organizationName,
    siteName,
    roomName,
    teams,
    splitFromTitle,
  };
}

/**
 * Lists event series with pagination, search and filters for the management view.
 * @param query - The filter and pagination parameters.
 * @returns Paginated event series.
 */
export async function listEventSeriesPaginated(query: {
  page?: number;
  limit?: number;
  search?: string;
  startFrom?: string;
  startTo?: string;
  siteId?: string;
  roomId?: string;
  teamId?: string;
  hasTeam?: boolean;
  organizationId: string;
}): Promise<PaginatedEventSeries> {
  logger.trace('eventService.listEventSeriesPaginated');
  const page = query.page ?? 0;
  const limit = query.limit ?? 50;
  const search = query.search?.trim();

  let baseQuery = db
    .selectFrom('event_series')
    .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
    .selectAll('event_series')
    .where('calendars.organization_id', '=', query.organizationId);
  let countQuery = db
    .selectFrom('event_series')
    .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
    .select(db.fn.countAll().as('count'))
    .where('calendars.organization_id', '=', query.organizationId);

  if (search) {
    baseQuery = baseQuery.where('event_series.title', 'ilike', `%${search}%`);
    countQuery = countQuery.where('event_series.title', 'ilike', `%${search}%`);
  }

  if (query.startFrom) {
    const from = new Date(query.startFrom);
    baseQuery = baseQuery.where('event_series.start', '>=', from);
    countQuery = countQuery.where('event_series.start', '>=', from);
  }

  if (query.startTo) {
    const to = new Date(query.startTo);
    baseQuery = baseQuery.where('event_series.start', '<=', to);
    countQuery = countQuery.where('event_series.start', '<=', to);
  }

  if (query.siteId) {
    baseQuery = baseQuery.where('event_series.site_id', '=', query.siteId);
    countQuery = countQuery.where('event_series.site_id', '=', query.siteId);
  }

  if (query.roomId) {
    baseQuery = baseQuery.where('event_series.room_id', '=', query.roomId);
    countQuery = countQuery.where('event_series.room_id', '=', query.roomId);
  }

  if (query.teamId) {
    baseQuery = baseQuery
      .innerJoin('event_series_teams', 'event_series_teams.event_series_id', 'event_series.id')
      .where('event_series_teams.team_id', '=', query.teamId)
      .groupBy('event_series.id');
    countQuery = countQuery
      .innerJoin('event_series_teams', 'event_series_teams.event_series_id', 'event_series.id')
      .where('event_series_teams.team_id', '=', query.teamId);
  }

  if (query.hasTeam !== undefined) {
    if (query.hasTeam) {
      baseQuery = baseQuery
        .innerJoin('event_series_teams', 'event_series_teams.event_series_id', 'event_series.id')
        .groupBy('event_series.id');
      countQuery = countQuery.innerJoin(
        'event_series_teams',
        'event_series_teams.event_series_id',
        'event_series.id',
      );
    } else {
      baseQuery = baseQuery
        .leftJoin('event_series_teams', 'event_series_teams.event_series_id', 'event_series.id')
        .where('event_series_teams.id', 'is', null)
        .groupBy('event_series.id');
      countQuery = countQuery
        .leftJoin('event_series_teams', 'event_series_teams.event_series_id', 'event_series.id')
        .where('event_series_teams.id', 'is', null);
    }
  }

  const [rows, countRow] = await Promise.all([
    baseQuery
      .orderBy('event_series.title', 'asc')
      .limit(limit)
      .offset(page * limit)
      .execute(),
    countQuery.executeTakeFirstOrThrow(),
  ]);

  const siteNames = await getSiteNames(rows.map(r => r.site_id));
  const roomNames = await getRoomNames(rows.map(r => r.room_id));
  const teamsMap = await getSeriesTeamsMap(rows.map(r => r.id));
  const organizationsByCalendar = await getCalendarOrganizations(rows.map(r => r.calendar_id));
  const splitFromTitles = await getSeriesTitlesMap(rows.map(r => r.split_from_series_id));

  const items = rows.map(row => {
    const organization = organizationsByCalendar.get(row.calendar_id);
    if (!organization) {
      throw new Error(`Organization for calendar ${row.calendar_id} not found!`);
    }
    return serializeSeriesManagement(
      row as EventSeries,
      organization,
      row.site_id ? (siteNames.get(row.site_id) ?? null) : null,
      row.room_id ? (roomNames.get(row.room_id) ?? null) : null,
      teamsMap.get(row.id) ?? [],
      row.split_from_series_id ? (splitFromTitles.get(row.split_from_series_id) ?? null) : null,
    );
  });

  return {
    items,
    total: Number(countRow.count),
    page,
    limit,
  };
}

/**
 * Gets a single event series with its site/room and teams for the management view.
 * @param seriesId - The series ID.
 * @returns The series with site/room and teams.
 */
export async function getEventSeriesManagement(
  seriesId: number,
): Promise<EventSeriesManagementResponse> {
  logger.trace('eventService.getEventSeriesManagement');
  const series = await getSeriesRowOrThrow(seriesId);
  const organization = await getCalendarOrganizationOrThrow(series.calendar_id);
  const siteName = series.site_id
    ? ((await getSiteNames([series.site_id])).get(series.site_id) ?? null)
    : null;
  const roomName = series.room_id
    ? ((await getRoomNames([series.room_id])).get(series.room_id) ?? null)
    : null;
  const teamsMap = await getSeriesTeamsMap([seriesId]);
  const splitFromTitles = await getSeriesTitlesMap([series.split_from_series_id]);
  return serializeSeriesManagement(
    series,
    organization,
    siteName,
    roomName,
    teamsMap.get(seriesId) ?? [],
    series.split_from_series_id ? (splitFromTitles.get(series.split_from_series_id) ?? null) : null,
  );
}

/**
 * Updates the site/room and team assignments of an event series.
 *
 * Assignment semantics:
 * - No site and no room: the event has no location.
 * - Site only (reserveWholeSite false): the event is at the site, room TBD.
 * - Site only (reserveWholeSite true): the event reserves the whole site.
 * - Site and room: the event is in a specific room within the site. When a
 *   room is set, the site is derived from the room if not given explicitly.
 * @param seriesId - The series ID.
 * @param data - The site, room, reserveWholeSite and team IDs.
 * @returns The updated series with site/room and teams.
 */
export async function updateEventSeriesConfig(
  seriesId: number,
  data: {
    siteId?: string | null;
    roomId?: string | null;
    reserveWholeSite?: boolean;
    teamIds?: string[];
  },
): Promise<EventSeriesManagementResponse> {
  logger.trace('eventService.updateEventSeriesConfig');
  await getSeriesRowOrThrow(seriesId);

  // Validate the site.
  if (data.siteId !== undefined && data.siteId !== null) {
    const site = await db
      .selectFrom('sites')
      .select('id')
      .where('id', '=', data.siteId)
      .executeTakeFirst();
    if (!site) {
      throw notFound(`Site ${data.siteId} not found!`);
    }
  }

  // Validate the room and derive its site when a room is given.
  let resolvedSiteId = data.siteId ?? undefined;
  if (data.roomId !== undefined && data.roomId !== null) {
    const room = await db
      .selectFrom('rooms')
      .select(['id', 'site_id'])
      .where('id', '=', data.roomId)
      .executeTakeFirst();
    if (!room) {
      throw notFound(`Room ${data.roomId} not found!`);
    }
    // If no explicit site is given, derive it from the room.
    if (resolvedSiteId === undefined) {
      resolvedSiteId = room.site_id;
    }
  }

  // The writes run in a transaction; the read-only lookups (organization,
  // site/room names, team map) run after it on the main db instance. This
  // avoids using db inside the transaction callback, which deadlocks on
  // single-connection databases like PGlite.
  const updated = await db.transaction().execute(async tx => {
    if (
      data.siteId !== undefined ||
      data.roomId !== undefined ||
      data.reserveWholeSite !== undefined
    ) {
      const updates: Record<string, unknown> = { updated_at: new Date() };
      if (data.siteId !== undefined) updates.site_id = data.siteId;
      if (data.roomId !== undefined) updates.room_id = data.roomId;
      if (data.reserveWholeSite !== undefined) updates.reserve_whole_site = data.reserveWholeSite;
      // When a room is assigned without an explicit site, derive the site.
      if (
        data.siteId === undefined &&
        data.roomId !== undefined &&
        data.roomId !== null &&
        resolvedSiteId !== undefined
      ) {
        updates.site_id = resolvedSiteId;
      }
      // When the room is cleared, also clear reserve_whole_site.
      if (data.roomId === null) {
        updates.reserve_whole_site = false;
      }
      await tx.updateTable('event_series').set(updates).where('id', '=', seriesId).execute();
    }

    if (data.teamIds !== undefined) {
      if (data.teamIds.length > 0) {
        const teams = await tx
          .selectFrom('teams')
          .select('id')
          .where('id', 'in', data.teamIds)
          .execute();
        if (teams.length !== data.teamIds.length) {
          throw notFound('One or more teams not found!');
        }
      }
      await tx.deleteFrom('event_series_teams').where('event_series_id', '=', seriesId).execute();
      if (data.teamIds.length > 0) {
        await tx
          .insertInto('event_series_teams')
          .values(data.teamIds.map(teamId => ({ event_series_id: seriesId, team_id: teamId })))
          .execute();
      }
    }

    return tx
      .selectFrom('event_series')
      .selectAll()
      .where('id', '=', seriesId)
      .executeTakeFirstOrThrow();
  });

  const organization = await getCalendarOrganizationOrThrow(updated.calendar_id);
  const siteName = updated.site_id
    ? ((await getSiteNames([updated.site_id])).get(updated.site_id) ?? null)
    : null;
  const roomName = updated.room_id
    ? ((await getRoomNames([updated.room_id])).get(updated.room_id) ?? null)
    : null;
  const teamsMap = await getSeriesTeamsMap([seriesId]);
  const splitFromTitles = await getSeriesTitlesMap([updated.split_from_series_id]);
  const conflicts = await findSeriesBookingConflicts(
    organization.organizationId,
    updated,
    seriesId,
  );
  return serializeSeriesManagement(
    updated,
    organization,
    siteName,
    roomName,
    teamsMap.get(seriesId) ?? [],
    updated.split_from_series_id
      ? (splitFromTitles.get(updated.split_from_series_id) ?? null)
      : null,
    conflicts,
  );
}
