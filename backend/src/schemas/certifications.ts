import { z } from 'zod';
import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH } from './common.js';

export const certificationPushSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
  organizationId: z.uuid(),
});

export const certificationUpdateSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH).optional(),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
});

export const certificationParamsSchema = z.object({
  organizationId: z.uuid(),
  certificationId: z.coerce.number().int(),
});

export type CertificationPush = z.infer<typeof certificationPushSchema>;
export type CertificationUpdate = z.infer<typeof certificationUpdateSchema>;
