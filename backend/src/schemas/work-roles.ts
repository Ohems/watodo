import { z } from 'zod';
import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH } from './common.js';

export const workRolePushSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
  organizationId: z.uuid(),
});

export const workRoleUpdateSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH).optional(),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
});

export const workRoleParamsSchema = z.object({
  organizationId: z.uuid(),
  workRoleId: z.coerce.number().int(),
});

// --- Certification Work Roles (link certifications to work roles) ---

export const certificationWorkRolePushSchema = z.object({
  certificationId: z.number().int(),
});

export const certificationWorkRoleParamsSchema = z.object({
  organizationId: z.uuid(),
  workRoleId: z.coerce.number().int(),
  certificationId: z.coerce.number().int(),
});

export type WorkRolePush = z.infer<typeof workRolePushSchema>;
export type WorkRoleUpdate = z.infer<typeof workRoleUpdateSchema>;
export type CertificationWorkRolePush = z.infer<typeof certificationWorkRolePushSchema>;
