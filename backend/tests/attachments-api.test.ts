import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The storage layer is mocked with an in-memory flag so tests can toggle
// whether object storage is "configured" and whether the instance runs in
// demo mode, without a real S3 server.
const storageState = vi.hoisted(() => ({
  configured: true,
  demoMode: false,
  uploads: [] as { key: string; body: Buffer }[],
  deletes: [] as string[],
  downloads: [] as { key: string; disposition: string }[],
}));

vi.mock('../src/services/storage-service.js', () => ({
  isStorageConfigured: () => storageState.configured,
  buildStorageKey: (_org: string | null, entityType: string, entityId: string, id: string) =>
    `key/${entityType}/${entityId}/${id}`,
  uploadObject: async (key: string, body: Buffer) => {
    storageState.uploads.push({ key, body });
  },
  deleteObject: async (key: string) => {
    storageState.deletes.push(key);
  },
  getDownloadUrl: async (key: string, _filename: string, disposition = 'attachment') => {
    storageState.downloads.push({ key, disposition });
    return `https://storage.test/${key}?signed=1`;
  },
}));

vi.mock('../src/config.js', async importOriginal => {
  const original = await importOriginal<typeof import('../src/config.js')>();
  return {
    config: new Proxy(original.config, {
      get: (target, prop) =>
        prop === 'demoMode'
          ? storageState.demoMode
          : (target as Record<string | symbol, unknown>)[prop],
    }),
  };
});

const { buildApp } = await import('../src/app.js');
const { db } = await import('../src/database.js');
const {
  addUserToOrganization,
  assignRole,
  createOrganization,
  createRole,
  createUser,
  resetDatabase,
} = await import('./helpers/fixtures.js');

interface Seed {
  organizationId: string;
  otherOrganizationId: string;
  adminToken: string;
  writerToken: string;
  memberToken: string;
  outsiderToken: string;
}

async function seed(): Promise<Seed> {
  const organizationId = randomUUID();
  const otherOrganizationId = randomUUID();
  await createOrganization('Attachments Org', { id: organizationId });
  await createOrganization('Other Org', { id: otherOrganizationId });

  const admin = await createUser('Attachment Admin');
  const writer = await createUser('Attachment Writer');
  const member = await createUser('Attachment Member');
  const outsider = await createUser('Attachment Outsider');

  await addUserToOrganization(admin.id, organizationId);
  await addUserToOrganization(writer.id, organizationId);
  await addUserToOrganization(member.id, organizationId);
  await addUserToOrganization(outsider.id, otherOrganizationId);

  const adminRoleId = await createRole(organizationId, 'Admin', ['admin']);
  const writerRoleId = await createRole(organizationId, 'Writer', ['organization:write']);
  const memberRoleId = await createRole(organizationId, 'Member', ['organization:read']);
  await assignRole(admin.id, adminRoleId);
  await assignRole(writer.id, writerRoleId);
  await assignRole(member.id, memberRoleId);

  return {
    organizationId,
    otherOrganizationId,
    adminToken: admin.token,
    writerToken: writer.token,
    memberToken: member.token,
    outsiderToken: outsider.token,
  };
}

function encodeMultipart(
  fields: Record<string, string>,
  file: { filename: string; contentType: string; content: string | Buffer } | null,
): { payload: Buffer; contentType: string } {
  const boundary = '----vitestboundary';
  const chunks: (string | Buffer)[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    );
  }
  if (file) {
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      file.content,
      '\r\n',
    );
  }
  chunks.push(`--${boundary}--\r\n`);
  return {
    payload: Buffer.concat(chunks.map(c => (typeof c === 'string' ? Buffer.from(c) : c))),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function upload(
  app: FastifyInstance,
  token: string,
  organizationId: string,
  fields: Record<string, string>,
  file: { filename: string; contentType: string; content: string | Buffer } | null = {
    filename: 'notes.txt',
    contentType: 'text/plain',
    content: 'hello',
  },
) {
  const { payload, contentType } = encodeMultipart(fields, file);
  return app.inject({
    method: 'POST',
    url: `/api/v1/organizations/${organizationId}/attachments`,
    payload,
    headers: { 'x-token': token, 'content-type': contentType },
  });
}

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDatabase();
  storageState.configured = true;
  storageState.demoMode = false;
  storageState.uploads = [];
  storageState.deletes = [];
  storageState.downloads = [];
});

describe('Attachments API', () => {
  describe('GET /api/v1/instance-config', () => {
    it('reports attachmentsEnabled and demoMode', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/instance-config' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ attachmentsEnabled: true, demoMode: false });
    });

    it('reports attachmentsEnabled=false when storage is not configured', async () => {
      storageState.configured = false;
      const res = await app.inject({ method: 'GET', url: '/api/v1/instance-config' });
      expect(res.json()).toMatchObject({ attachmentsEnabled: false });
    });
  });

  describe('GET /api/v1/organizations/:organizationId/attachments', () => {
    it('requires authentication', async () => {
      const s = await seed();
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${s.organizationId}/attachments?entityType=organization&entityId=${s.organizationId}`,
      });
      expect(res.statusCode).toBe(401);
    });

    it('rejects users who are not members of the organization', async () => {
      const s = await seed();
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${s.organizationId}/attachments?entityType=organization&entityId=${s.organizationId}`,
        headers: { 'x-token': s.outsiderToken },
      });
      expect(res.statusCode).toBe(403);
    });

    it('returns an empty list for a member', async () => {
      const s = await seed();
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${s.organizationId}/attachments?entityType=organization&entityId=${s.organizationId}`,
        headers: { 'x-token': s.memberToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual([]);
    });

    it('lists uploaded attachments', async () => {
      const s = await seed();
      const uploadRes = await upload(app, s.adminToken, s.organizationId, {
        entityType: 'organization',
        entityId: s.organizationId,
      });
      expect(uploadRes.statusCode).toBe(201);
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${s.organizationId}/attachments?entityType=organization&entityId=${s.organizationId}`,
        headers: { 'x-token': s.memberToken },
      });
      expect(res.statusCode).toBe(200);
      const items = res.json() as { filename: string; entityType: string }[];
      expect(items).toHaveLength(1);
      expect(items[0].filename).toBe('notes.txt');
      expect(items[0].entityType).toBe('organization');
    });
  });

  describe('POST /api/v1/organizations/:organizationId/attachments', () => {
    it('uploads a file for a user with the entity write permission', async () => {
      const s = await seed();
      const res = await upload(app, s.writerToken, s.organizationId, {
        entityType: 'organization',
        entityId: s.organizationId,
      });
      expect(res.statusCode).toBe(201);
      const body = res.json() as { id: string; filename: string; sizeBytes: number };
      expect(body.filename).toBe('notes.txt');
      expect(body.sizeBytes).toBe(5);
      expect(storageState.uploads).toHaveLength(1);
    });

    it('rejects a plain member without write permission', async () => {
      const s = await seed();
      const res = await upload(app, s.memberToken, s.organizationId, {
        entityType: 'organization',
        entityId: s.organizationId,
      });
      expect(res.statusCode).toBe(403);
    });

    it('rejects uploads when object storage is not configured', async () => {
      storageState.configured = false;
      const s = await seed();
      const res = await upload(app, s.adminToken, s.organizationId, {
        entityType: 'organization',
        entityId: s.organizationId,
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toMatch(/not configured/i);
    });

    it('rejects uploads in demo mode', async () => {
      storageState.demoMode = true;
      const s = await seed();
      const res = await upload(app, s.adminToken, s.organizationId, {
        entityType: 'organization',
        entityId: s.organizationId,
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toMatch(/demo mode/i);
    });

    it('rejects attachments to an entity of another organization', async () => {
      const s = await seed();
      const res = await upload(app, s.adminToken, s.organizationId, {
        entityType: 'organization',
        entityId: s.otherOrganizationId,
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('GET /api/v1/attachments/:attachmentId/download', () => {
    it('redirects to a signed URL for a member', async () => {
      const s = await seed();
      const created = (
        await upload(app, s.adminToken, s.organizationId, {
          entityType: 'organization',
          entityId: s.organizationId,
        })
      ).json() as { id: string };
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/attachments/${created.id}/download`,
        headers: { 'x-token': s.memberToken },
      });
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toMatch(/^https:\/\/storage\.test\//);
    });

    it('serves PDFs inline and other files as downloads', async () => {
      const s = await seed();
      const pdf = (
        await upload(
          app,
          s.adminToken,
          s.organizationId,
          {
            entityType: 'organization',
            entityId: s.organizationId,
          },
          {
            filename: 'doc.pdf',
            contentType: 'application/pdf',
            content: '%PDF-1.4',
          },
        )
      ).json() as { id: string };
      const txt = (
        await upload(app, s.adminToken, s.organizationId, {
          entityType: 'organization',
          entityId: s.organizationId,
        })
      ).json() as { id: string };

      await app.inject({
        method: 'GET',
        url: `/api/v1/attachments/${pdf.id}/download`,
        headers: { 'x-token': s.memberToken },
      });
      await app.inject({
        method: 'GET',
        url: `/api/v1/attachments/${txt.id}/download`,
        headers: { 'x-token': s.memberToken },
      });
      expect(storageState.downloads).toHaveLength(2);
      expect(storageState.downloads[0].disposition).toBe('inline');
      expect(storageState.downloads[1].disposition).toBe('attachment');
    });

    it('rejects non-members', async () => {
      const s = await seed();
      const created = (
        await upload(app, s.adminToken, s.organizationId, {
          entityType: 'organization',
          entityId: s.organizationId,
        })
      ).json() as { id: string };
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/attachments/${created.id}/download`,
        headers: { 'x-token': s.outsiderToken },
      });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('DELETE /api/v1/attachments/:attachmentId', () => {
    it('deletes the attachment for a user with write permission', async () => {
      const s = await seed();
      const created = (
        await upload(app, s.adminToken, s.organizationId, {
          entityType: 'organization',
          entityId: s.organizationId,
        })
      ).json() as { id: string };
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/attachments/${created.id}`,
        headers: { 'x-token': s.writerToken },
      });
      expect(res.statusCode).toBe(200);
      expect(storageState.deletes).toHaveLength(1);
    });

    it('rejects deletion by a plain member', async () => {
      const s = await seed();
      const created = (
        await upload(app, s.adminToken, s.organizationId, {
          entityType: 'organization',
          entityId: s.organizationId,
        })
      ).json() as { id: string };
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/attachments/${created.id}`,
        headers: { 'x-token': s.memberToken },
      });
      expect(res.statusCode).toBe(403);
    });

    it('rejects deletion in demo mode', async () => {
      storageState.demoMode = true;
      const s = await seed();
      const created = (
        await upload(app, s.adminToken, s.organizationId, {
          entityType: 'organization',
          entityId: s.organizationId,
        })
      ).json() as { id: string };
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/v1/attachments/${created.id}`,
        headers: { 'x-token': s.adminToken },
      });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('profile picture endpoints', () => {
    function uploadAvatar(
      app2: FastifyInstance,
      token: string,
      file: { filename: string; contentType: string; content: string | Buffer },
    ) {
      const { payload, contentType } = encodeMultipart({}, file);
      return app2.inject({
        method: 'POST',
        url: '/api/v1/users/@me/profile-picture',
        payload,
        headers: { 'x-token': token, 'content-type': contentType },
      });
    }

    it('uploads an image as profile picture', async () => {
      const s = await seed();
      // A real 1x1 PNG so thumbnail generation succeeds.
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      const res = await uploadAvatar(app, s.memberToken, {
        filename: 'avatar.png',
        contentType: 'image/png',
        content: png,
      });
      expect(res.statusCode).toBe(201);
      expect((res.json() as { kind: string }).kind).toBe('avatar');
      // The original plus a scaled-down WebP thumbnail were uploaded.
      expect(storageState.uploads).toHaveLength(2);
      expect(storageState.uploads.some(u => u.key.endsWith('.thumb.webp'))).toBe(true);
    });

    it('serves the original when the image cannot be thumbnailed', async () => {
      const s = await seed();
      const res = await uploadAvatar(app, s.memberToken, {
        filename: 'avatar.png',
        contentType: 'image/png',
        content: 'not-a-real-image',
      });
      expect(res.statusCode).toBe(201);
      // Only the original was uploaded; no thumbnail.
      expect(storageState.uploads).toHaveLength(1);
      expect(storageState.uploads.some(u => u.key.endsWith('.thumb.webp'))).toBe(false);
    });

    it('rejects non-image profile pictures', async () => {
      const s = await seed();
      const res = await uploadAvatar(app, s.memberToken, {
        filename: 'notes.txt',
        contentType: 'text/plain',
        content: 'hello',
      });
      expect(res.statusCode).toBe(400);
    });

    it('serves the thumbnail via a redirect and deletes it again', async () => {
      const s = await seed();
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      const created = await uploadAvatar(app, s.memberToken, {
        filename: 'avatar.png',
        contentType: 'image/png',
        content: png,
      });
      expect(created.statusCode).toBe(201);
      const userId = (created.json() as { entityId: string }).entityId;

      const avatarRes = await app.inject({
        method: 'GET',
        url: `/api/v1/users/${userId}/avatar`,
        headers: { 'x-token': s.adminToken },
      });
      expect(avatarRes.statusCode).toBe(302);
      expect(avatarRes.headers.location).toMatch(/^https:\/\/storage\.test\//);
      // The redirect targets the scaled-down thumbnail, not the original.
      const lastDownload = storageState.downloads.at(-1);
      expect(lastDownload?.disposition).toBe('inline');
      expect(lastDownload?.key.endsWith('.thumb.webp')).toBe(true);

      const deleteRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/users/@me/profile-picture',
        headers: { 'x-token': s.memberToken },
      });
      expect(deleteRes.statusCode).toBe(200);

      const goneRes = await app.inject({
        method: 'GET',
        url: `/api/v1/users/${userId}/avatar`,
        headers: { 'x-token': s.adminToken },
      });
      expect(goneRes.statusCode).toBe(404);
    });

    it('downscales large avatars to 256x256 but never upscales small ones', async () => {
      const { default: sharp } = await import('sharp');
      const s = await seed();
      // A large non-square image.
      const largePng = await sharp({
        create: { width: 1000, height: 500, channels: 3, background: '#336699' },
      })
        .png()
        .toBuffer();
      const largeRes = await uploadAvatar(app, s.memberToken, {
        filename: 'large.png',
        contentType: 'image/png',
        content: largePng,
      });
      expect(largeRes.statusCode).toBe(201);
      const largeThumb = storageState.uploads.find(u => u.key.endsWith('.thumb.webp'));
      expect(largeThumb).toBeDefined();
      const largeMeta = await sharp(largeThumb?.body ?? Buffer.alloc(0)).metadata();
      expect(largeMeta.width).toBe(256);
      expect(largeMeta.height).toBe(256);

      // A tiny 1x1 image must keep its natural size (no upscaling).
      const tinyPng = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      const tinyRes = await uploadAvatar(app, s.memberToken, {
        filename: 'tiny.png',
        contentType: 'image/png',
        content: tinyPng,
      });
      expect(tinyRes.statusCode).toBe(201);
      const tinyThumb = storageState.uploads.filter(u => u.key.endsWith('.thumb.webp')).at(-1);
      expect(tinyThumb).toBeDefined();
      const tinyMeta = await sharp(tinyThumb?.body ?? Buffer.alloc(0)).metadata();
      expect(tinyMeta.width).toBe(1);
      expect(tinyMeta.height).toBe(1);
    });

    it('replaces an existing avatar without violating the unique index', async () => {
      const s = await seed();
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      const first = await uploadAvatar(app, s.memberToken, {
        filename: 'avatar.png',
        contentType: 'image/png',
        content: png,
      });
      expect(first.statusCode).toBe(201);
      const second = await uploadAvatar(app, s.memberToken, {
        filename: 'new-avatar.png',
        contentType: 'image/png',
        content: png,
      });
      expect(second.statusCode).toBe(201);
      // Still exactly one avatar row for the user, and the old blobs were deleted.
      const userId = (second.json() as { entityId: string }).entityId;
      const avatarRows = await db
        .selectFrom('attachments')
        .selectAll()
        .where('entity_type', '=', 'user')
        .where('entity_id', '=', userId)
        .where('kind', '=', 'avatar')
        .execute();
      expect(avatarRows).toHaveLength(1);
      expect(avatarRows[0].id).toBe((second.json() as { id: string }).id);
      const avatarRes = await app.inject({
        method: 'GET',
        url: `/api/v1/users/${userId}/avatar`,
        headers: { 'x-token': s.memberToken },
      });
      expect(avatarRes.statusCode).toBe(302);
      expect(storageState.deletes.length).toBeGreaterThan(0);
    });

    it('blocks profile picture uploads in demo mode', async () => {
      storageState.demoMode = true;
      const s = await seed();
      const res = await uploadAvatar(app, s.memberToken, {
        filename: 'avatar.png',
        contentType: 'image/png',
        content: 'pngdata',
      });
      expect(res.statusCode).toBe(403);
    });
  });
});
