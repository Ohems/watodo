import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { badRequest, forbidden } from '../http-error.js';
import { getAuth } from '../middleware/auth.js';
import { hasPermission, PERMISSIONS } from '../permissions.js';
import type { AttachmentEntityType } from '../schemas/attachments.js';
import {
  attachmentListQuerySchema,
  attachmentUploadFieldsSchema,
  organizationParamsSchema,
} from '../schemas/index.js';
import {
  assertOrganizationMembership,
  createAttachment,
  deleteAttachment,
  deleteUserAvatar,
  getAttachmentOrThrow,
  getUserAvatar,
  listAttachments,
  setUserAvatar,
} from '../services/attachment-service.js';
import type { AuthContext } from '../services/auth-service.js';
import { getDownloadUrl, isStorageConfigured } from '../services/storage-service.js';

interface OrgParams {
  Params: { organizationId: string };
}

interface AttachmentParams {
  Params: { attachmentId: string };
}

interface UserParams {
  Params: { userId: string };
}

interface ParsedUpload {
  fields: Record<string, string>;
  file: { filename: string; contentType: string; buffer: Buffer } | null;
}

/** Reads the multipart body into its text fields and a single file part. */
async function parseMultipartUpload(request: FastifyRequest): Promise<ParsedUpload> {
  if (!request.isMultipart()) {
    throw badRequest('Expected a multipart/form-data request!');
  }
  const fields: Record<string, string> = {};
  let file: ParsedUpload['file'] = null;
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      if (file) throw badRequest('Only one file can be uploaded at a time!');
      // toBuffer() enforces the file size limit configured on the plugin.
      const buffer = await part.toBuffer();
      file = { filename: part.filename, contentType: part.mimetype, buffer };
    } else {
      fields[part.fieldname] = String(part.value);
    }
  }
  return { fields, file };
}

/** Guards mutations: object storage must be configured and demo mode blocks writes. */
function assertStorageWritable(): void {
  if (!isStorageConfigured()) {
    throw forbidden('Object storage is not configured on this instance!');
  }
  if (config.demoMode) {
    throw forbidden('Attachments cannot be modified in demo mode!');
  }
}

/** The organization-wide write permission required to modify attachments of an entity type. */
function requiredWritePermission(entityType: AttachmentEntityType): string | null {
  switch (entityType) {
    case 'organization':
      return PERMISSIONS.ORGANIZATION_WRITE;
    case 'team':
      return PERMISSIONS.TEAM_MANAGEMENT_WRITE;
    case 'event_series':
    case 'event_occurrence':
      return PERMISSIONS.EVENTS_WRITE;
    case 'work_role':
      return PERMISSIONS.WORK_ROLE_MANAGEMENT_WRITE;
    case 'user':
      // User attachments are allowed for the user themself or user managers.
      return null;
  }
}

/**
 * Throws 403 unless the user may modify attachments of the given entity:
 * the mapped organization-wide write permission, or (for user entities) the
 * user themself / a user manager.
 */
function assertCanWriteAttachment(
  auth: AuthContext,
  entityType: AttachmentEntityType,
  entityId: string,
): void {
  if (entityType === 'user') {
    if (entityId === auth.user.id) return;
    if (hasPermission(auth.permissions, PERMISSIONS.USER_MANAGEMENT_WRITE)) return;
    throw forbidden('Insufficient rights!');
  }
  const permission = requiredWritePermission(entityType);
  if (permission && hasPermission(auth.permissions, permission)) return;
  throw forbidden('Insufficient rights!');
}

export async function listAttachmentsHandler(
  request: FastifyRequest<OrgParams & { Querystring: unknown }>,
  reply: FastifyReply,
): Promise<void> {
  const { organizationId } = organizationParamsSchema.parse(request.params);
  const query = attachmentListQuerySchema.parse(request.query);
  const auth = getAuth(request);
  if (!auth) throw forbidden('Not authenticated!');
  await assertOrganizationMembership(auth.user.id, organizationId);
  const attachments = await listAttachments(organizationId, query);
  return reply.status(200).send(attachments);
}

export async function uploadAttachmentHandler(
  request: FastifyRequest<OrgParams>,
  reply: FastifyReply,
): Promise<void> {
  const { organizationId } = organizationParamsSchema.parse(request.params);
  const auth = getAuth(request);
  if (!auth) throw forbidden('Not authenticated!');
  assertStorageWritable();
  await assertOrganizationMembership(auth.user.id, organizationId);
  const { fields, file } = await parseMultipartUpload(request);
  const { entityType, entityId } = attachmentUploadFieldsSchema.parse(fields);
  if (!file) throw badRequest('A file is required!');
  if (file.buffer.length > config.s3MaxUploadBytes) {
    throw badRequest('The file exceeds the maximum upload size!');
  }
  assertCanWriteAttachment(auth, entityType, entityId);
  const attachment = await createAttachment({
    organizationId,
    entityType,
    entityId,
    kind: 'file',
    file,
    uploadedBy: auth.user.id,
  });
  return reply.status(201).send(attachment);
}

export async function downloadAttachmentHandler(
  request: FastifyRequest<AttachmentParams>,
  reply: FastifyReply,
): Promise<void> {
  const { attachmentId } = request.params;
  const auth = getAuth(request);
  if (!auth) throw forbidden('Not authenticated!');
  const attachment = await getAttachmentOrThrow(attachmentId);
  if (attachment.organization_id !== null) {
    await assertOrganizationMembership(auth.user.id, attachment.organization_id);
  }
  // PDFs are served inline so the browser renders them in a tab; everything
  // else keeps the download disposition.
  const disposition = attachment.content_type === 'application/pdf' ? 'inline' : 'attachment';
  const url = await getDownloadUrl(attachment.storage_key, attachment.filename, disposition);
  return reply.redirect(url, 302);
}

export async function deleteAttachmentHandler(
  request: FastifyRequest<AttachmentParams>,
  reply: FastifyReply,
): Promise<void> {
  const { attachmentId } = request.params;
  const auth = getAuth(request);
  if (!auth) throw forbidden('Not authenticated!');
  assertStorageWritable();
  const attachment = await getAttachmentOrThrow(attachmentId);
  if (attachment.organization_id !== null) {
    await assertOrganizationMembership(auth.user.id, attachment.organization_id);
  }
  assertCanWriteAttachment(auth, attachment.entity_type, attachment.entity_id);
  await deleteAttachment(attachmentId);
  return reply.status(200).send({ success: true });
}

export async function uploadProfilePictureHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const auth = getAuth(request);
  if (!auth) throw forbidden('Not authenticated!');
  assertStorageWritable();
  const { file } = await parseMultipartUpload(request);
  if (!file) throw badRequest('A file is required!');
  if (!file.contentType.startsWith('image/')) {
    throw badRequest('The profile picture must be an image!');
  }
  if (file.buffer.length > config.s3MaxUploadBytes) {
    throw badRequest('The file exceeds the maximum upload size!');
  }
  const avatar = await setUserAvatar(auth.user.id, file);
  return reply.status(201).send(avatar);
}

export async function deleteProfilePictureHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const auth = getAuth(request);
  if (!auth) throw forbidden('Not authenticated!');
  assertStorageWritable();
  await deleteUserAvatar(auth.user.id);
  return reply.status(200).send({ success: true });
}

export async function getUserAvatarHandler(
  request: FastifyRequest<UserParams>,
  reply: FastifyReply,
): Promise<void> {
  const { userId } = request.params;
  const auth = getAuth(request);
  if (!auth) throw forbidden('Not authenticated!');
  const avatar = await getUserAvatar(userId);
  if (!avatar) {
    return reply.status(404).send({ error: 'No profile picture set!' });
  }
  // Serve the scaled-down thumbnail when available; the original stays in
  // storage. Inline so it can be used directly as an <img> src.
  const key = avatar.thumbnail_key ?? avatar.storage_key;
  const url = await getDownloadUrl(key, avatar.filename, 'inline');
  return reply.redirect(url, 302);
}
