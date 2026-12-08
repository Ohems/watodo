import { z } from 'zod';
import { MAX_NAME_LENGTH } from './common.js';

export const calendarPushSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  organizationId: z.uuid(),
  googleCalendarId: z.string().nullable().optional(),
});

// --- Calendar list query ---

export const calendarListQuerySchema = z.object({
  organizationId: z.uuid(),
});

export type CalendarPush = z.infer<typeof calendarPushSchema>;
export type CalendarListQuery = z.infer<typeof calendarListQuerySchema>;
