import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { isStorageConfigured } from '../services/storage-service.js';

/**
 * Reports instance-level settings the frontend needs before or regardless of
 * authentication. Public like the demo status endpoint: it exposes no user
 * data, only deployment configuration. `attachmentsEnabled` tells the
 * frontend whether to show attachment/profile-picture UI (object storage
 * configured); `demoMode` tells it that uploads are blocked.
 */
export async function getInstanceConfigHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  return reply.status(200).send({
    multiOrg: config.multiOrg,
    attachmentsEnabled: isStorageConfigured(),
    demoMode: config.demoMode,
    autoApproveUsers: config.autoApproveUsers,
  });
}
