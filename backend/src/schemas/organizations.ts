import { z } from 'zod';
import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH } from './common.js';

export const organizationParamsSchema = z.object({
  organizationId: z.uuid(),
});

export const organizationUserParamsSchema = z.object({
  organizationId: z.uuid(),
  userId: z.uuid(),
});

export const organizationUpdateSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH).optional(),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
  defaultTimezone: z.string().min(1).max(64).optional(),
});

export type OrganizationUpdate = z.infer<typeof organizationUpdateSchema>;
