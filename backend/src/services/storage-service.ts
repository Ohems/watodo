import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';
import { createLogger } from '../logger.js';

const logger = createLogger('storage-service');

/** How long a generated download URL stays valid. */
const DOWNLOAD_URL_TTL_SECONDS = 60 * 60;

let client: S3Client | null = null;

/** True when all required S3 settings are configured and object storage is usable. */
export function isStorageConfigured(): boolean {
  return config.s3Configured;
}

function getClient(): S3Client {
  if (!client) {
    client = new S3Client({
      region: config.s3Region,
      ...(config.s3Endpoint ? { endpoint: config.s3Endpoint } : {}),
      credentials: {
        accessKeyId: config.s3AccessKeyId,
        secretAccessKey: config.s3SecretAccessKey,
      },
      // Path-style addressing is required by RustFS/Garage/MinIO and most
      // self-hosted servers; AWS S3 uses virtual-host style by default.
      forcePathStyle: config.s3ForcePathStyle,
    });
  }
  return client;
}

/** Builds the object key for an attachment: <org>/<entityType>/<entityId>/<attachmentId>-<filename>. */
export function buildStorageKey(
  organizationId: string | null,
  entityType: string,
  entityId: string,
  attachmentId: string,
  filename: string,
): string {
  // Keep only safe characters in the filename part of the key.
  const safeName = filename.replaceAll(/[^a-zA-Z0-9._-]+/g, '_');
  const prefix = organizationId
    ? `${organizationId}/${entityType}/${entityId}`
    : `user/${entityId}`;
  return `${prefix}/${attachmentId}-${safeName}`;
}

/** Uploads a blob to the bucket. Throws when storage is not configured. */
export async function uploadObject(key: string, body: Buffer, contentType: string): Promise<void> {
  if (!isStorageConfigured()) {
    throw new Error('Object storage is not configured');
  }
  await getClient().send(
    new PutObjectCommand({
      Bucket: config.s3Bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
  logger.debug({ key, bytes: body.length }, 'Uploaded object to storage');
}

/** Deletes a blob from the bucket. Missing objects are not an error. */
export async function deleteObject(key: string): Promise<void> {
  if (!isStorageConfigured()) return;
  await getClient().send(new DeleteObjectCommand({ Bucket: config.s3Bucket, Key: key }));
  logger.debug({ key }, 'Deleted object from storage');
}

/**
 * Generates a short-lived presigned download URL for an object. The response
 * carries Content-Disposition: attachment so browsers download the file
 * under its original filename.
 */
export async function getDownloadUrl(
  key: string,
  filename: string,
  disposition: 'attachment' | 'inline' = 'attachment',
): Promise<string> {
  if (!isStorageConfigured()) {
    throw new Error('Object storage is not configured');
  }
  return getSignedUrl(
    getClient(),
    new GetObjectCommand({
      Bucket: config.s3Bucket,
      Key: key,
      ResponseContentDisposition: `${disposition}; filename="${filename.replaceAll('"', '')}"`,
    }),
    { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
  );
}
