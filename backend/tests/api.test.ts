import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import {
  addUserToOrganization,
  assignRole,
  createOrganization,
  createRole,
  createUser,
  resetDatabase,
} from './helpers/fixtures.js';

// The login flow stores its OAuth state in Redis. Mock the Redis module with
// an in-memory store (the same pattern as first-login.test.ts and
// account-api.test.ts) so the auth tests are deterministic and do not depend
// on a Redis server being available. Without the mock, ioredis retries the
// connection with exponential backoff when Redis is down and the login
// requests hang instead of failing fast.
vi.mock('../src/redis.js', () => {
  const redisStore = new Map<string, string>();
  return {
    getRedisClient: () => ({
      set: async (key: string, value: string) => {
        redisStore.set(key, value);
      },
      get: async (key: string) => redisStore.get(key) ?? null,
      exists: async (key: string) => (redisStore.has(key) ? 1 : 0),
      del: async (key: string) => {
        redisStore.delete(key);
      },
    }),
    connectRedis: async () => {},
    disconnectRedis: async () => {},
  };
});

describe('Health API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/health', () => {
    it('should return 200 OK on /api/health', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/health',
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.status).toBe('ok');
      expect(body.timestamp).toBeDefined();
    });

    it('should allow credentialed CORS only from the configured origin', async () => {
      const allowed = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { origin: config.appUrl },
      });
      expect(allowed.headers['access-control-allow-origin']).toBe(config.appUrl);
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const foreign = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { origin: 'https://evil.example.com' },
      });
      expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should not leak internal error details on 500 responses', async () => {
      const testApp = await buildApp();
      testApp.get('/api/v1/trigger-internal-error', async () => {
        throw new Error('sensitive database detail');
      });
      await testApp.ready();

      const response = await testApp.inject({
        method: 'GET',
        url: '/api/v1/trigger-internal-error',
      });
      expect(response.statusCode).toBe(500);
      const body = response.json();
      expect(body.error).toBe('Internal Server Error');
      expect(JSON.stringify(body)).not.toContain('sensitive database detail');

      await testApp.close();
    });
  });

  it('should return 404 on unknown routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/nonexistent',
    });

    expect(response.statusCode).toBe(404);
  });

  describe('GET /api/v1/instance-config', () => {
    it('should return the instance configuration without auth', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/instance-config',
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.multiOrg).toBe(config.multiOrg);
    });
  });
});

describe('Auth API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/auth/:provider/login', () => {
    it('should redirect to Discord on login with a server-generated state bound to a cookie', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/discord/login?returnUrl=/home',
      });

      expect(response.statusCode).toBe(302);
      const location = response.headers.location as string;
      expect(location).toContain('discord.com/oauth2/authorize');
      const state = new URL(location).searchParams.get('state');
      expect(state).toBeTruthy();
      // The state is bound to this browser via a short-lived httpOnly cookie.
      expect(response.headers['set-cookie']).toContain(`oauth_state=${state}`);
    });

    it('should ignore a client-supplied state parameter', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/discord/login?state=attacker-controlled',
      });

      expect(response.statusCode).toBe(302);
      const location = response.headers.location as string;
      expect(location).not.toContain('state=attacker-controlled');
    });

    it('should return 400 on login with an unsupported provider', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/twitter/login',
      });

      expect(response.statusCode).toBe(400);
    });

    it('should return 400 on login with a returnUrl on a foreign origin', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/auth/discord/login?returnUrl=${encodeURIComponent('https://evil.example.com/phish')}`,
      });

      expect(response.statusCode).toBe(400);
    });

    it('should return 400 on login with a protocol-relative returnUrl', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/auth/discord/login?returnUrl=${encodeURIComponent('//evil.example.com')}`,
      });

      expect(response.statusCode).toBe(400);
    });

    it('should accept a returnUrl on the configured app origin', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/auth/discord/login?returnUrl=${encodeURIComponent(config.appUrl)}`,
      });

      // The returnUrl itself must pass validation
      expect(response.statusCode).toBe(302);
    });

    it('should redirect to the provider on login for each supported provider', async () => {
      const authorizationUrls: Record<string, string> = {
        discord: 'discord.com/oauth2/authorize',
        google: 'accounts.google.com/o/oauth2/v2/auth',
        microsoft: 'login.microsoftonline.com',
      };
      for (const provider of ['discord', 'google', 'microsoft']) {
        const response = await app.inject({
          method: 'GET',
          url: `/api/v1/auth/${provider}/login?state=test-state-${provider}`,
        });

        // All providers are configured via the placeholder credentials in .env.test
        expect(response.statusCode).toBe(302);
        expect(response.headers.location).toContain(authorizationUrls[provider]);
      }
    });
  });

  describe('GET /api/v1/auth/:provider/callback', () => {
    it('should return 400 on callback without code', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/discord/callback',
      });

      expect(response.statusCode).toBe(400);
    });

    it('should return 400 on callback without the state cookie', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/discord/callback?code=abc&state=xyz',
      });

      expect(response.statusCode).toBe(400);
    });

    it('should return 400 on callback when the state cookie does not match the state parameter', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/discord/callback?code=abc&state=xyz',
        cookies: { oauth_state: 'a-different-state' },
      });

      expect(response.statusCode).toBe(400);
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    it('should return 401 on logout without token', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
      });

      expect(response.statusCode).toBe(401);
    });
  });

  describe('GET /api/v1/auth/logout', () => {
    it('should not be routed anymore (logout is POST-only, so it cannot be triggered by a cross-site navigation)', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/logout',
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('GET /api/v1/auth/providers', () => {
    it('should list the supported auth providers', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/providers',
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      const ids = body.providers.map((provider: { id: string }) => provider.id).sort();
      expect(ids).toEqual(['discord', 'google', 'microsoft']);
      for (const provider of body.providers) {
        expect(provider.name).toBeTruthy();
        expect(typeof provider.configured).toBe('boolean');
      }
    });
  });
});

describe('Users API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/users', () => {
    it('should return 401 without auth token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/users',
      });

      expect(response.statusCode).toBe(401);
    });
  });
});

describe('Roles API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/organizations/:organizationId/roles', () => {
    it('should return 401 without auth token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/organizations/00000000-0000-0000-0000-000000000000/roles',
      });

      expect(response.statusCode).toBe(401);
    });
  });

  describe('POST /api/v1/organizations/:organizationId/roles/:roleId/assignments', () => {
    it('should return 401 without auth token', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/organizations/00000000-0000-0000-0000-000000000000/roles/1/assignments',
        payload: { userId: '00000000-0000-0000-0000-000000000001' },
      });

      expect(response.statusCode).toBe(401);
    });
  });
});

describe('Events API', () => {
  let app: FastifyInstance;

  const seriesId = '1';
  const occurrenceStart = encodeURIComponent('2026-01-05T10:00:00.000Z');

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  /** Builds the test for the unauthenticated (401) case of one endpoint. */
  const returns401 =
    (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: Record<string, string>) =>
    async (): Promise<void> => {
      const response = await app.inject({ method, url, payload });
      expect(response.statusCode).toBe(401);
    };

  describe('GET /api/v1/event-series', () => {
    it('should return 401 without auth token', returns401('GET', '/api/v1/event-series'));

    it('should return 403 with invalid token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/event-series',
        headers: { 'x-token': 'invalid-token' },
      });

      // 403 if DB is available (auth check runs), 500 if DB connection fails
      expect([403, 500]).toContain(response.statusCode);
    });
  });

  describe('GET /api/v1/event-series/occurrences', () => {
    it(
      'should return 401 without auth token',
      returns401(
        'GET',
        '/api/v1/event-series/occurrences?start=2026-01-01T00:00:00.000Z&end=2026-02-01T00:00:00.000Z',
      ),
    );
  });

  describe('POST /api/v1/event-series', () => {
    it(
      'should return 401 without auth token',
      returns401('POST', '/api/v1/event-series', { title: 'Test' }),
    );
  });

  describe('GET /api/v1/event-series/:seriesId', () => {
    it(
      'should return 401 without auth token',
      returns401('GET', `/api/v1/event-series/${seriesId}`),
    );
  });

  describe('PATCH /api/v1/event-series/:seriesId', () => {
    it(
      'should return 401 without auth token',
      returns401('PATCH', `/api/v1/event-series/${seriesId}`, { title: 'Test' }),
    );
  });

  describe('DELETE /api/v1/event-series/:seriesId', () => {
    it(
      'should return 401 without auth token',
      returns401('DELETE', `/api/v1/event-series/${seriesId}`),
    );
  });

  describe('GET /api/v1/event-series/:seriesId/occurrences', () => {
    it(
      'should return 401 without auth token',
      returns401(
        'GET',
        `/api/v1/event-series/${seriesId}/occurrences?start=2026-01-01T00:00:00.000Z&end=2026-02-01T00:00:00.000Z`,
      ),
    );
  });

  describe('GET /api/v1/event-series/:seriesId/occurrences/:occurrenceStart', () => {
    it(
      'should return 401 without auth token',
      returns401('GET', `/api/v1/event-series/${seriesId}/occurrences/${occurrenceStart}`),
    );
  });

  describe('POST /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/cancel', () => {
    it(
      'should return 401 without auth token',
      returns401('POST', `/api/v1/event-series/${seriesId}/occurrences/${occurrenceStart}/cancel`),
    );
  });

  describe('POST /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/reschedule', () => {
    it(
      'should return 401 without auth token',
      returns401(
        'POST',
        `/api/v1/event-series/${seriesId}/occurrences/${occurrenceStart}/reschedule`,
        { start: '2026-01-06T10:00:00.000Z' },
      ),
    );
  });

  describe('POST /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/split', () => {
    it(
      'should return 401 without auth token',
      returns401('POST', `/api/v1/event-series/${seriesId}/occurrences/${occurrenceStart}/split`, {
        title: 'Test',
      }),
    );
  });

  describe('DELETE /api/v1/event-series/:seriesId/occurrences/:occurrenceStart/exception', () => {
    it(
      'should return 401 without auth token',
      returns401(
        'DELETE',
        `/api/v1/event-series/${seriesId}/occurrences/${occurrenceStart}/exception`,
      ),
    );
  });

  describe('GET /api/v1/event-series/:seriesId/exceptions', () => {
    it(
      'should return 401 without auth token',
      returns401('GET', `/api/v1/event-series/${seriesId}/exceptions`),
    );
  });

  describe('GET /api/v1/event-series/:seriesId/work-roles', () => {
    it(
      'should return 401 without auth token',
      returns401('GET', `/api/v1/event-series/${seriesId}/work-roles`),
    );
  });

  describe('POST /api/v1/event-series/:seriesId/work-roles', () => {
    it(
      'should return 401 without auth token',
      returns401('POST', `/api/v1/event-series/${seriesId}/work-roles`, { title: 'Slot' }),
    );
  });

  describe('PATCH /api/v1/event-series/:seriesId/work-roles/:workRoleId', () => {
    it(
      'should return 401 without auth token',
      returns401('PATCH', `/api/v1/event-series/${seriesId}/work-roles/1`, { title: 'Slot' }),
    );
  });

  describe('DELETE /api/v1/event-series/:seriesId/work-roles/:workRoleId', () => {
    it(
      'should return 401 without auth token',
      returns401('DELETE', `/api/v1/event-series/${seriesId}/work-roles/1`),
    );
  });

  describe('POST /api/v1/event-series/:seriesId/work-roles/:workRoleId/assignments', () => {
    it(
      'should return 401 without auth token',
      returns401('POST', `/api/v1/event-series/${seriesId}/work-roles/1/assignments`, {
        userId: '00000000-0000-0000-0000-000000000001',
      }),
    );
  });

  describe('DELETE /api/v1/event-series/:seriesId/work-roles/:workRoleId/assignments/:assignmentId', () => {
    it(
      'should return 401 without auth token',
      returns401('DELETE', `/api/v1/event-series/${seriesId}/work-roles/1/assignments/1`),
    );
  });

  describe('GET /api/v1/event-series/:seriesId/comments', () => {
    it(
      'should return 401 without auth token',
      returns401('GET', `/api/v1/event-series/${seriesId}/comments`),
    );
  });

  describe('POST /api/v1/event-series/:seriesId/comments', () => {
    it(
      'should return 401 without auth token',
      returns401('POST', `/api/v1/event-series/${seriesId}/comments`, { body: 'Hi' }),
    );
  });

  describe('PATCH /api/v1/event-series/:seriesId/comments/:commentId', () => {
    it(
      'should return 401 without auth token',
      returns401('PATCH', `/api/v1/event-series/${seriesId}/comments/1`, { body: 'Hi' }),
    );
  });

  describe('DELETE /api/v1/event-series/:seriesId/comments/:commentId', () => {
    it(
      'should return 401 without auth token',
      returns401('DELETE', `/api/v1/event-series/${seriesId}/comments/1`),
    );
  });
});

describe('Organizations API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/organizations', () => {
    it('should return 401 without auth token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/organizations',
      });

      expect(response.statusCode).toBe(401);
    });
  });
});

describe('Calendars API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/calendars', () => {
    it('should return 401 without auth token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/calendars',
      });

      expect(response.statusCode).toBe(401);
    });

    it('should return 403 with invalid token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/calendars',
        headers: { 'x-token': 'invalid-token' },
      });

      // 403 if DB is available (auth check runs), 500 if DB connection fails
      expect([403, 500]).toContain(response.statusCode);
    });
  });

  describe('POST /api/v1/calendars', () => {
    it('should return 401 without auth token', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/calendars',
        payload: {
          name: 'Test Calendar',
          organizationId: '00000000-0000-0000-0000-000000000000',
        },
      });

      expect(response.statusCode).toBe(401);
    });
  });
});

describe('GET /docs (Swagger UI)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should return 401 without a token', async () => {
    const response = await app.inject({ method: 'GET', url: '/docs/' });
    expect(response.statusCode).toBe(401);
  });

  it('should return 401 for the OpenAPI spec endpoint without a token', async () => {
    const response = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(response.statusCode).toBe(401);
  });

  it('should return 403 for an authenticated user without the admin permission', async () => {
    const user = await createUser('Regular User');
    const response = await app.inject({
      method: 'GET',
      url: '/docs/',
      headers: { 'x-token': user.token },
    });
    expect(response.statusCode).toBe(403);
  });

  it('should return 200 for an admin user', async () => {
    const user = await createUser('Admin User');
    const organizationId = await createOrganization('Docs Org');
    await addUserToOrganization(user.id, organizationId);
    const roleId = await createRole(organizationId, 'Admin', ['admin']);
    await assignRole(user.id, roleId);

    const response = await app.inject({
      method: 'GET',
      url: '/docs/',
      headers: { 'x-token': user.token },
    });
    expect(response.statusCode).toBe(200);
  });
});
