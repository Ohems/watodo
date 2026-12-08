import { z } from 'zod';
import {
  MAX_BODY_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_SEARCH_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_VALUE_LENGTH,
} from './common.js';

/** ISO 8601 weekday: 1 = Monday .. 7 = Sunday. */
export const isoWeekdaySchema = z.number().int().min(1).max(7);

/**
 * Recurrence rule for an event series. The backend serializes this to a
 * canonical RRULE string with the rrule library; `until` is an instant and is
 * stored as the wall-clock time in the series' timezone.
 */
const recurrenceBaseSchema = {
  interval: z.number().int().min(1).max(366).optional(),
  until: z.iso.datetime().optional(),
  count: z.number().int().min(1).max(100000).optional(),
};

export const recurrenceSchema = z
  .discriminatedUnion('freq', [
    z.strictObject({
      freq: z.literal('DAILY'),
      byWeekdays: z.array(isoWeekdaySchema).min(1).max(7).optional(),
      ...recurrenceBaseSchema,
    }),
    z.strictObject({
      freq: z.literal('WEEKLY'),
      byWeekdays: z.array(isoWeekdaySchema).min(1).max(7).optional(),
      ...recurrenceBaseSchema,
    }),
    z.strictObject({
      freq: z.literal('MONTHLY'),
      byMonthDays: z.array(z.number().int().min(1).max(31)).min(1).max(31).optional(),
      ...recurrenceBaseSchema,
    }),
    z.strictObject({
      freq: z.literal('YEARLY'),
      ...recurrenceBaseSchema,
    }),
  ])
  .nullable();

export const eventSeriesPushSchema = z.object({
  title: z.string().min(1).max(MAX_TITLE_LENGTH),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).nullable().optional(),
  calendarId: z.uuid(),
  start: z.iso.datetime(),
  durationMinutes: z.number().int().min(1).max(43200).optional(),
  isAllDay: z.boolean().optional(),
  timezone: z.string().min(1).max(64).optional(),
  isVisible: z.boolean().optional(),
  isPublic: z.boolean().optional(),
  recurrence: recurrenceSchema.optional(),
  siteId: z.uuid().nullable().optional(),
  roomId: z.uuid().nullable().optional(),
  reserveWholeSite: z.boolean().optional(),
});

export const eventSeriesUpdateSchema = eventSeriesPushSchema.partial();

/**
 * Clone request: creates a copy of an existing series with a new schedule.
 * `start` and `recurrence` (null = one-off) define the new schedule and are
 * required; every other field is optional and inherited from the source
 * series when omitted.
 */
export const eventSeriesCloneSchema = z.object({
  start: z.iso.datetime(),
  recurrence: recurrenceSchema,
  title: z.string().min(1).max(MAX_TITLE_LENGTH).optional(),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).nullable().optional(),
  calendarId: z.uuid().optional(),
  isPublic: z.boolean().optional(),
  durationMinutes: z.number().int().min(1).max(43200).optional(),
  isAllDay: z.boolean().optional(),
  timezone: z.string().min(1).max(64).optional(),
  isVisible: z.boolean().optional(),
  siteId: z.uuid().nullable().optional(),
  roomId: z.uuid().nullable().optional(),
  reserveWholeSite: z.boolean().optional(),
});

export type EventSeriesClone = z.infer<typeof eventSeriesCloneSchema>;

// --- Occurrence filter ---

export const occurrenceFilterSchema = z.object({
  scope: z.enum(['all', 'team', 'mine', 'involved']).optional(),
  siteId: z.uuid().optional(),
  roomId: z.uuid().optional(),
  teamId: z.uuid().optional(),
  /** Only occurrences that still have at least one unfilled work role slot (staffing view). */
  unfilledOnly: z.coerce.boolean().optional(),
  /** Only occurrences with at least one unfilled critical slot (staffing view). */
  criticalOnly: z.coerce.boolean().optional(),
  /** Only public series (unauthenticated calendar feed). */
  publicOnly: z.coerce.boolean().optional(),
});

export type OccurrenceFilter = z.infer<typeof occurrenceFilterSchema>;

// The organization filter is optional here because the Home page lists
// occurrences across all organizations (every other view passes it).
export const occurrenceRangeQuerySchema = z
  .object({
    start: z.iso.datetime(),
    end: z.iso.datetime(),
    calendarId: z.uuid().optional(),
    organizationId: z.uuid().optional(),
  })
  .extend(occurrenceFilterSchema.shape);

export const occurrenceStartSchema = z.iso.datetime();

// --- User event assignments (org user profile card) ---

// The date span is optional; the controller defaults to one month back and
// forward from the current date.
export const userEventAssignmentsQuerySchema = z.object({
  start: z.iso.datetime().optional(),
  end: z.iso.datetime().optional(),
  page: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export type UserEventAssignmentsQuery = z.infer<typeof userEventAssignmentsQuerySchema>;

export const cancelOccurrenceSchema = z.object({
  /** When true, the occurrence and all following occurrences are cancelled (the series is truncated before it). */
  following: z.boolean().optional(),
});

export const exceptionsQuerySchema = z.object({
  page: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export type ExceptionsQuery = z.infer<typeof exceptionsQuerySchema>;

export const rescheduleOccurrenceSchema = z.object({
  start: z.iso.datetime(),
  end: z.iso.datetime().optional(),
});

export const eventWorkRolePushSchema = z.object({
  title: z.string().min(1).max(MAX_TITLE_LENGTH),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
  occurrenceStart: z.iso.datetime().nullable().optional(),
  /** Scope the slot to a materialized occurrence (inherited copy). */
  occurrenceId: z.number().int().nullable().optional(),
  isCritical: z.boolean().optional(),
  workRoleId: z.number().int().nullable().optional(),
});

export const eventWorkRoleUpdateSchema = eventWorkRolePushSchema.partial();

export const eventWorkRoleAssignmentSchema = z.object({
  userId: z.uuid(),
});

// Bulk assignment: assign one user to the same slot across many occurrences.
export const bulkAssignmentSchema = z.object({
  userId: z.uuid(),
  occurrenceStarts: z.array(z.iso.datetime()).min(1).max(500),
});

export type BulkAssignmentInput = z.infer<typeof bulkAssignmentSchema>;

// Staffing workload aggregate over a range (org-scoped, events:read).
export const staffingWorkloadQuerySchema = z.object({
  start: z.iso.datetime(),
  end: z.iso.datetime(),
  siteId: z.uuid().optional(),
  roomId: z.uuid().optional(),
  teamId: z.uuid().optional(),
});

export type StaffingWorkloadQuery = z.infer<typeof staffingWorkloadQuerySchema>;

export const eventCommentPushSchema = z.object({
  body: z.string().min(1).max(MAX_BODY_LENGTH),
  occurrenceStart: z.iso.datetime().nullable().optional(),
});

export const eventCommentUpdateSchema = z.object({
  body: z.string().min(1).max(MAX_BODY_LENGTH),
});

export const eventCommentsQuerySchema = z.object({
  occurrenceStart: z.iso.datetime().optional(),
});

export const eventWorkRolesQuerySchema = z.object({
  occurrenceStart: z.iso.datetime().optional(),
  /** Only the parent (series-level) slots; used by the series management UI. */
  parentOnly: z.coerce.boolean().optional(),
});

// --- Event info slots ---

// Info slots are form-like text fields defined on the series (parent). The
// push/update schemas are only used at the series level; occurrence-level
// writes may only set the value (eventInfoSlotValueSchema).
export const eventInfoSlotPushSchema = z.object({
  title: z.string().min(1).max(MAX_TITLE_LENGTH),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
  value: z.string().max(MAX_VALUE_LENGTH).nullable().optional(),
});

export const eventInfoSlotUpdateSchema = eventInfoSlotPushSchema.partial();

// Occurrence-level update: only the filled text may change; info slots cannot
// be added or deleted per occurrence.
export const eventInfoSlotValueSchema = z.object({
  value: z.string().max(MAX_VALUE_LENGTH).nullable(),
});

export const eventInfoSlotsQuerySchema = z.object({
  occurrenceStart: z.iso.datetime().optional(),
});

// --- Assignment candidates ---

// Optional occurrence range: candidates with an overlapping absence are
// flagged `hasAbsence` (same semantics as GET /api/v1/users/list).
export const assignmentCandidatesQuerySchema = z.object({
  start: z.iso.datetime().optional(),
  end: z.iso.datetime().optional(),
});

export type AssignmentCandidatesQuery = z.infer<typeof assignmentCandidatesQuerySchema>;

// --- Event series management query ---

// The management view only ever shows the active organization, so the
// organization filter is required.
export const eventSeriesListQuerySchema = z.object({
  page: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  search: z.string().max(MAX_SEARCH_LENGTH).optional(),
  startFrom: z.iso.datetime().optional(),
  startTo: z.iso.datetime().optional(),
  siteId: z.uuid().optional(),
  roomId: z.uuid().optional(),
  teamId: z.uuid().optional(),
  hasTeam: z.coerce.boolean().optional(),
  organizationId: z.uuid(),
});

// --- Event series list query ---

export const eventSeriesQuerySchema = z.object({
  calendarId: z.uuid().optional(),
  organizationId: z.uuid(),
});

// --- Event series site/room/team update ---

export const eventSeriesConfigSchema = z.object({
  siteId: z.uuid().nullable().optional(),
  roomId: z.uuid().nullable().optional(),
  reserveWholeSite: z.boolean().optional(),
  teamIds: z.array(z.uuid()).optional(),
});

export type RecurrenceInput = z.infer<typeof recurrenceSchema>;
export type EventSeriesPush = z.infer<typeof eventSeriesPushSchema>;
export type EventSeriesUpdate = z.infer<typeof eventSeriesUpdateSchema>;
export type OccurrenceRangeQuery = z.infer<typeof occurrenceRangeQuerySchema>;
export type CancelOccurrenceInput = z.infer<typeof cancelOccurrenceSchema>;
export type RescheduleOccurrenceInput = z.infer<typeof rescheduleOccurrenceSchema>;
export type EventWorkRolePush = z.infer<typeof eventWorkRolePushSchema>;
export type EventWorkRoleUpdate = z.infer<typeof eventWorkRoleUpdateSchema>;
export type EventWorkRoleAssignmentInput = z.infer<typeof eventWorkRoleAssignmentSchema>;
export type EventCommentPush = z.infer<typeof eventCommentPushSchema>;
export type EventCommentUpdate = z.infer<typeof eventCommentUpdateSchema>;
export type EventCommentsQuery = z.infer<typeof eventCommentsQuerySchema>;
export type EventWorkRolesQuery = z.infer<typeof eventWorkRolesQuerySchema>;
export type EventInfoSlotPush = z.infer<typeof eventInfoSlotPushSchema>;
export type EventInfoSlotUpdate = z.infer<typeof eventInfoSlotUpdateSchema>;
export type EventInfoSlotValueUpdate = z.infer<typeof eventInfoSlotValueSchema>;
export type EventInfoSlotsQuery = z.infer<typeof eventInfoSlotsQuerySchema>;
export type EventSeriesListQuery = z.infer<typeof eventSeriesListQuerySchema>;
export type EventSeriesQuery = z.infer<typeof eventSeriesQuerySchema>;
export type EventSeriesConfig = z.infer<typeof eventSeriesConfigSchema>;
