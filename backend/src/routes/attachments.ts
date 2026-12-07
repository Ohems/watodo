import type { FastifyInstance } from 'fastify';
import {
  deleteAttachmentHandler,
  deleteProfilePictureHandler,
  downloadAttachmentHandler,
  getUserAvatarHandler,
  listAttachmentsHandler,
  uploadAttachmentHandler,
  uploadProfilePictureHandler,
} from '../controllers/attachment-controller.js';
import { requirePermissions } from '../middleware/auth.js';

interface OrgParams {
  Params: { organizationId: string };
}

interface AttachmentParams {
  Params: { attachmentId: string };
}

interface UserParams {
  Params: { userId: string };
}

/**
 * Attachment routes. Listing and downloading only require membership in the
 * attachment's organization (enforced in the controller); uploading and
 * deleting additionally require the write permission of the attached entity's
 * domain. All routes require authentication.
 */
export async function attachmentRoutes(app: FastifyInstance): Promise<void> {
  const auth = requirePermissions();

  app.get<OrgParams>(
    '/api/v1/organizations/:organizationId/attachments',
    { preHandler: auth },
    listAttachmentsHandler,
  );

  app.post<OrgParams>(
    '/api/v1/organizations/:organizationId/attachments',
    { preHandler: auth },
    uploadAttachmentHandler,
  );

  app.get<AttachmentParams>(
    '/api/v1/attachments/:attachmentId/download',
    { preHandler: auth },
    downloadAttachmentHandler,
  );

  app.delete<AttachmentParams>(
    '/api/v1/attachments/:attachmentId',
    { preHandler: auth },
    deleteAttachmentHandler,
  );

  app.post('/api/v1/users/@me/profile-picture', { preHandler: auth }, uploadProfilePictureHandler);

  app.delete(
    '/api/v1/users/@me/profile-picture',
    { preHandler: auth },
    deleteProfilePictureHandler,
  );

  app.get<UserParams>('/api/v1/users/:userId/avatar', { preHandler: auth }, getUserAvatarHandler);
}
