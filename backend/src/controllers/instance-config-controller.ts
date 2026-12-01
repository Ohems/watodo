import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';

/**
 * Reports instance-level settings the frontend needs before or regardless of
 * authentication. Public like the demo status endpoint: it exposes no user
 * data, only deployment configuration.
 */
export async function getInstanceConfigHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  return reply.status(200).send({ multiOrg: config.multiOrg });
}
