import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { config } from './config.js';
import { logger } from './logger.js';
import { requirePermissions } from './middleware/auth.js';
import { PERMISSIONS } from './permissions.js';
import { registerRoutes } from './routes/index.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      // pino-pretty transport in development so Fastify's own logs use the same
      // human-readable format as the app logger (src/logger.ts) instead of raw
      // JSON. Omitted in other modes.
      ...(config.nodeEnv === 'development'
        ? {
            transport: {
              target: 'pino-pretty',
              options: {
                colorize: true,
                translateTime: 'SYS:standard',
                ignore: 'pid,hostname',
              },
            },
          }
        : {}),
    },
    // Explicit body size cap (default 1 MB) and request timeout so slow or
    // oversized requests cannot hold connections/memory indefinitely.
    bodyLimit: config.bodyLimitBytes,
    requestTimeout: config.requestTimeoutMs,
    // Only trust X-Forwarded-For from the configured reverse proxies. When
    // unset, no proxy is trusted, so the rate-limit key cannot be spoofed.
    trustProxy: config.trustedProxyIps ? config.trustedProxyIps.split(',') : false,
  });

  await app.register(helmet);
  // Only the configured origins (default: APP_URL) may make credentialed
  // cross-origin requests; reflecting any origin would let arbitrary sites
  // call the API with the victim's cookie.
  await app.register(cors, {
    origin: config.corsOrigin,
    credentials: true,
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    // Key authenticated requests by token (falling back to IP) so one user
    // cannot exhaust the per-IP budget shared behind a proxy.
    keyGenerator: request => {
      const token = (request.headers['x-token'] as string | undefined)?.trim();
      return token ? `token:${token}` : (request.ip ?? 'unknown');
    },
  });

  await app.register(cookie);

  // Multipart parsing for attachment uploads. The file size cap matches the
  // configured max attachment size so oversized uploads are rejected while
  // streaming to memory.
  await app.register(multipart, {
    limits: { files: 1, fileSize: config.s3MaxUploadBytes },
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Watodo API Documentation',
        version: '0.1.0',
      },
      servers: [{ url: config.baseUrl }],
    },
  });

  // The API docs expose the full API surface, so they sit behind an auth gate
  // (admin permission) instead of being public on a real deployment. The hook
  // is added inside an encapsulated context so it applies only to the
  // swagger-ui routes (including the /docs/json spec), not the whole app.
  await app.register(async docsApp => {
    docsApp.addHook('preHandler', requirePermissions(PERMISSIONS.ADMIN));
    await docsApp.register(swaggerUi, {
      routePrefix: '/docs',
    });
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'Validation error',
        statusCode: 400,
        details: error.issues,
      });
    }

    const statusCode = error.statusCode ?? 500;
    logger.error({ err: error, url: request.url }, 'Request error');
    return reply.status(statusCode).send({
      // Never leak internal error details (e.g. database errors) to
      // clients; only 4xx messages are safe to pass through.
      error: statusCode < 500 ? error.message || 'Internal Server Error' : 'Internal Server Error',
      statusCode,
    });
  });

  app.setNotFoundHandler((request, reply) => {
    return reply.status(404).send({ error: 'Not Found', path: request.url });
  });

  await registerRoutes(app);

  return app;
}
