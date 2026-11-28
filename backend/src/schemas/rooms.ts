import { z } from 'zod';
import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH } from './common.js';

export const roomPushSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
  siteId: z.uuid(),
  organizationId: z.uuid(),
});

export const roomUpdateSchema = z.object({
  name: z.string().min(1).max(MAX_NAME_LENGTH).optional(),
  description: z.string().max(MAX_DESCRIPTION_LENGTH).optional(),
});

export const roomParamsSchema = z.object({
  organizationId: z.uuid(),
  siteId: z.uuid(),
  roomId: z.uuid(),
});

export type RoomPush = z.infer<typeof roomPushSchema>;
export type RoomUpdate = z.infer<typeof roomUpdateSchema>;
