import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { createLogger } from '../logger.js';
import { enterDemo } from '../services/demo-service.js';

const logger = createLogger('demo-controller');

/**
 * Reports whether this instance runs in demo mode. The frontend login page
 * uses this to decide between OAuth provider buttons and the "Enter demo
 * mode" button. Always available (no auth), even in non-demo mode (returns
 * { demo: false }).
 */
export async function demoStatusHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  logger.trace('demoController.status');
  return reply.status(200).send({ demo: config.demoMode });
}

/**
 * Issues a demo session for the anchor user. Only registered when
 * DEMO_MODE=true (see routes/index.ts), so it returns 404 in normal mode.
 * The session token is set as an httpOnly cookie (never returned in the
 * response body, so it cannot leak into XSS-readable storage or logs).
 */
export async function demoEnterHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  logger.trace('demoController.enter');
  const userAgent = request.headers['user-agent'] ?? '';
  const result = await enterDemo(userAgent);
  reply.setCookie('token', result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
  return reply.status(200).send({ userId: result.userId, userName: result.userName });
}
