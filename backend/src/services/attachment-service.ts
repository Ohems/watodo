import { randomUUID } from 'node:crypto';
import type { Kysely, Transaction } from 'kysely';
import { db } from '../database.js';
import type { Attachment, AttachmentEntityType, AttachmentKind, Database } from '../db/types.js';
import { forbidden, notFound } from '../http-error.js';
import { createLogger } from '../logger.js';
import type { AttachmentListQuery, AttachmentResponse } from '../schemas/attachments.js';
import { buildStorageKey, deleteObject, uploadObject } from './storage-service.js';

const logger = createLogger('attachment-service');

/** Max length of the original filename kept in the metadata. */
const MAX_FILENAME_LENGTH = 255;

/** Edge length in px of the square avatar thumbnail served to clients. */
const AVATAR_THUMBNAIL_SIZE = 256;

/**
 * Generates a square, center-cropped WebP thumbnail of an avatar and uploads
 * it next to the original. Returns the thumbnail key, or null when the image
 * cannot be processed (the original is then served instead).
 */
async function createAvatarThumbnail(buffer: Buffer, storageKey: string): Promise<string | null> {
  try {
    // Lazy import: sharp is a heavy native dependency, only needed for avatars.
    const { default: sharp } = await import('sharp');
    const thumbnail = await sharp(buffer)
      // Never upscale: small images keep their natural size (CSS scales them
      // for display); large ones are center-cropped to a square and downscaled.
      .resize(AVATAR_THUMBNAIL_SIZE, AVATAR_THUMBNAIL_SIZE, {
        fit: 'cover',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();
    const thumbnailKey = `${storageKey}.thumb.webp`;
    await uploadObject(thumbnailKey, thumbnail, 'image/webp');
    return thumbnailKey;
  } catch (error) {
    logger.warn({ error }, 'Could not create avatar thumbnail, serving the original image');
    return null;
  }
}

export interface AttachmentFile {
  filename: string;
  contentType: string;
  buffer: Buffer;
}

/** Maps a row to the camelCase API response shape. */
export function toAttachmentResponse(row: Attachment): AttachmentResponse {
  return {
    id: row.id,
    organizationId: row.organization_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    kind: row.kind,
    filename: row.filename,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
  };
}

/** Throws 403 when the user is not a member of the organization. */
export async function assertOrganizationMembership(
  userId: string,
  organizationId: string,
): Promise<void> {
  const membership = await db
    .selectFrom('user_organizations')
    .select('user_id')
    .where('user_id', '=', userId)
    .where('organization_id', '=', organizationId)
    .executeTakeFirst();
  if (!membership) {
    throw forbidden('You are not a member of this organization!');
  }
}

/**
 * Throws 404 when the entity does not exist in the organization. Keeps
 * attachments from pointing at entities of another organization.
 */
export async function assertEntityInOrganization(
  organizationId: string,
  entityType: AttachmentEntityType,
  entityId: string,
): Promise<void> {
  let exists: unknown;
  switch (entityType) {
    case 'organization':
      exists = await db
        .selectFrom('organizations')
        .select('id')
        .where('id', '=', organizationId)
        .where('id', '=', entityId)
        .executeTakeFirst();
      break;
    case 'team':
      exists = await db
        .selectFrom('teams')
        .select('id')
        .where('id', '=', entityId)
        .where('organization_id', '=', organizationId)
        .executeTakeFirst();
      break;
    case 'event_series':
      exists = await db
        .selectFrom('event_series')
        .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
        .select('event_series.id')
        .where('event_series.id', '=', Number.parseInt(entityId, 10))
        .where('calendars.organization_id', '=', organizationId)
        .executeTakeFirst();
      break;
    case 'event_occurrence':
      exists = await db
        .selectFrom('event_occurrences')
        .innerJoin('event_series', 'event_series.id', 'event_occurrences.event_series_id')
        .innerJoin('calendars', 'calendars.id', 'event_series.calendar_id')
        .select('event_occurrences.id')
        .where('event_occurrences.id', '=', Number.parseInt(entityId, 10))
        .where('calendars.organization_id', '=', organizationId)
        .executeTakeFirst();
      break;
    case 'user':
      exists = await db
        .selectFrom('user_organizations')
        .select('user_id')
        .where('user_id', '=', entityId)
        .where('organization_id', '=', organizationId)
        .executeTakeFirst();
      break;
    case 'work_role':
      exists = await db
        .selectFrom('work_roles')
        .select('id')
        .where('id', '=', Number.parseInt(entityId, 10))
        .where('organization_id', '=', organizationId)
        .executeTakeFirst();
      break;
  }
  if (!exists) {
    throw notFound('The attached entity was not found in this organization!');
  }
}

/** Lists the attachments of one entity, newest first. */
export async function listAttachments(
  organizationId: string,
  query: AttachmentListQuery,
): Promise<AttachmentResponse[]> {
  const rows = await db
    .selectFrom('attachments')
    .selectAll()
    .where('organization_id', '=', organizationId)
    .where('entity_type', '=', query.entityType)
    .where('entity_id', '=', query.entityId)
    .$if(query.kind !== undefined, qb => qb.where('kind', '=', query.kind ?? 'file'))
    .orderBy('created_at', 'desc')
    .execute();
  return rows.map(toAttachmentResponse);
}

/**
 * Uploads a file to object storage and records the attachment row. The blob is
 * uploaded first; if the database insert fails, the orphaned object is removed.
 */
export async function createAttachment(options: {
  organizationId: string | null;
  entityType: AttachmentEntityType;
  entityId: string;
  kind: AttachmentKind;
  file: AttachmentFile;
  uploadedBy: string;
  /** When true (avatars), also upload a scaled-down square thumbnail. */
  makeThumbnail?: boolean;
  /**
   * For avatars: id of the existing avatar row to replace. The old row is
   * deleted and the new one inserted in a single transaction, so the
   * one-avatar-per-user unique index is never violated mid-swap.
   */
  replaceAvatarOf?: string;
}): Promise<AttachmentResponse> {
  const {
    organizationId,
    entityType,
    entityId,
    kind,
    file,
    uploadedBy,
    makeThumbnail,
    replaceAvatarOf,
  } = options;
  if (organizationId !== null) {
    await assertEntityInOrganization(organizationId, entityType, entityId);
  }
  const id = randomUUID();
  const filename = file.filename.slice(0, MAX_FILENAME_LENGTH) || 'file';
  const contentType = file.contentType || 'application/octet-stream';
  const storageKey = buildStorageKey(organizationId, entityType, entityId, id, filename);
  await uploadObject(storageKey, file.buffer, contentType);
  const thumbnailKey = makeThumbnail ? await createAvatarThumbnail(file.buffer, storageKey) : null;
  try {
    const insertRow = (executor: Kysely<Database> | Transaction<Database>) =>
      executor
        .insertInto('attachments')
        .values({
          id,
          organization_id: organizationId,
          entity_type: entityType,
          entity_id: entityId,
          kind,
          filename,
          content_type: contentType,
          size_bytes: file.buffer.length,
          storage_key: storageKey,
          thumbnail_key: thumbnailKey,
          uploaded_by: uploadedBy,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    const row = replaceAvatarOf
      ? await db.transaction().execute(async tx => {
          await tx.deleteFrom('attachments').where('id', '=', replaceAvatarOf).execute();
          return insertRow(tx);
        })
      : await insertRow(db);
    return toAttachmentResponse(row);
  } catch (error) {
    // Do not leave orphaned blobs behind when the metadata insert failed.
    await deleteObject(storageKey).catch(() => {});
    if (thumbnailKey) await deleteObject(thumbnailKey).catch(() => {});
    throw error;
  }
}

/** Fetches one attachment or throws 404. */
export async function getAttachmentOrThrow(id: string): Promise<Attachment> {
  const row = await db
    .selectFrom('attachments')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst();
  if (!row) {
    throw notFound('Attachment not found!');
  }
  return row;
}

/** Deletes the attachment row and its blobs (original + thumbnail) from object storage. */
export async function deleteAttachment(id: string): Promise<void> {
  const row = await getAttachmentOrThrow(id);
  await db.deleteFrom('attachments').where('id', '=', id).execute();
  await deleteObject(row.storage_key).catch(() => {});
  if (row.thumbnail_key) await deleteObject(row.thumbnail_key).catch(() => {});
}

/** Returns the user's avatar attachment, or null when none is set. */
export async function getUserAvatar(userId: string): Promise<Attachment | null> {
  const row = await db
    .selectFrom('attachments')
    .selectAll()
    .where('entity_type', '=', 'user')
    .where('entity_id', '=', userId)
    .where('kind', '=', 'avatar')
    .executeTakeFirst();
  return row ?? null;
}

/** Sets the user's profile picture, replacing any existing avatar. */
export async function setUserAvatar(
  userId: string,
  file: AttachmentFile,
): Promise<AttachmentResponse> {
  const existing = await getUserAvatar(userId);
  const created = await createAttachment({
    organizationId: null,
    entityType: 'user',
    entityId: userId,
    kind: 'avatar',
    file,
    uploadedBy: userId,
    makeThumbnail: true,
    replaceAvatarOf: existing?.id,
  });
  // The row swap succeeded; remove the replaced avatar's blobs.
  if (existing) {
    await deleteObject(existing.storage_key).catch(() => {});
    if (existing.thumbnail_key) await deleteObject(existing.thumbnail_key).catch(() => {});
  }
  return created;
}

/** Removes the user's profile picture. No-op when none is set. */
export async function deleteUserAvatar(userId: string): Promise<void> {
  const existing = await getUserAvatar(userId);
  if (!existing) return;
  await db.deleteFrom('attachments').where('id', '=', existing.id).execute();
  await deleteObject(existing.storage_key).catch(() => {});
  if (existing.thumbnail_key) await deleteObject(existing.thumbnail_key).catch(() => {});
}
