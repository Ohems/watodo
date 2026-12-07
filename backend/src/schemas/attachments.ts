import { z } from 'zod';
import type { AttachmentEntityType, AttachmentKind } from '../db/types.js';

export const attachmentEntityTypeSchema = z.enum([
  'organization',
  'team',
  'event_series',
  'event_occurrence',
  'user',
  'work_role',
]);

export const attachmentKindSchema = z.enum(['file', 'avatar']);

export type AttachmentEntityTypeParam = z.infer<typeof attachmentEntityTypeSchema>;

/** Query params for listing the attachments of one entity. */
export const attachmentListQuerySchema = z.object({
  entityType: attachmentEntityTypeSchema,
  entityId: z.string().min(1).max(64),
  kind: attachmentKindSchema.optional(),
});

export type AttachmentListQuery = z.infer<typeof attachmentListQuerySchema>;

/** The entity an upload belongs to (multipart form fields). */
export const attachmentUploadFieldsSchema = z.object({
  entityType: attachmentEntityTypeSchema,
  entityId: z.string().min(1).max(64),
});

export type AttachmentUploadFields = z.infer<typeof attachmentUploadFieldsSchema>;

/** Serialized attachment returned by the API (camelCase). */
export const attachmentSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid().nullable(),
  entityType: attachmentEntityTypeSchema,
  entityId: z.string(),
  kind: attachmentKindSchema,
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
  uploadedBy: z.uuid(),
  createdAt: z.coerce.date(),
});

export type AttachmentResponse = z.infer<typeof attachmentSchema>;

export type { AttachmentEntityType, AttachmentKind };
