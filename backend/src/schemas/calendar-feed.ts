/**
 * Query schemas for the iCalendar feed endpoints. Calendar clients (Google
 * Calendar, Apple Calendar, Outlook) subscribe to a plain HTTPS URL and
 * cannot send custom headers, so the personal feed authenticates with the
 * user's feed token in the `token` query parameter instead of `x-token`.
 */
import { z } from 'zod';

/** Scope of the personal feed: which occurrences are included. */
export const calendarFeedScopeSchema = z.enum(['all', 'team', 'mine', 'involved']);

export type CalendarFeedScope = z.infer<typeof calendarFeedScopeSchema>;

/** Personal feed query: `token` is read by the auth preHandler, the rest here. */
export const personalCalendarFeedQuerySchema = z.object({
  token: z.string().min(1),
  scope: calendarFeedScopeSchema.default('involved'),
  start: z.iso.datetime().optional(),
  end: z.iso.datetime().optional(),
});

export type PersonalCalendarFeedQuery = z.infer<typeof personalCalendarFeedQuerySchema>;

/**
 * Comma-separated list of event series IDs (e.g. `seriesId=3,7`). Parsed into
 * a deduplicated list of positive integers; empty or invalid entries fail
 * validation.
 */
const seriesIdsParamSchema = z
  .string()
  .min(1)
  .transform((value, ctx) => {
    const ids = value
      .split(',')
      .map(part => Number.parseInt(part.trim(), 10))
      .filter(id => Number.isInteger(id) && id > 0);
    if (ids.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'seriesId must contain at least one series ID!' });
      return z.NEVER;
    }
    return [...new Set(ids)];
  });

/** Public feed query: no auth, but always scoped to one organization. */
export const publicCalendarFeedQuerySchema = z.object({
  organizationId: z.uuid(),
  seriesId: seriesIdsParamSchema.optional(),
  start: z.iso.datetime().optional(),
  end: z.iso.datetime().optional(),
});

export type PublicCalendarFeedQuery = z.infer<typeof publicCalendarFeedQuerySchema>;
