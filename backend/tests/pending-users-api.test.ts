import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import {
  addUserToOrganization,
  assignRole,
  createOrganization,
  createRole,
  createUser,
  resetDatabase,
} from './helpers/fixtures.js';

interface Seed {
  organizationId: string;
  adminToken: string;
  memberToken: string;
  pendingUserId: string;
}

async function seed(): Promise<Seed> {
  const organizationId = await createOrganization(`Pending Test Org ${randomUUID()}`);
  const admin = await createUser('Admin User');
  const member = await createUser('Member User');
  const pending = await createUser('Pending User');
  await addUserToOrganization(admin.id, organizationId);
  await addUserToOrganization(member.id, organizationId);
  // pending user intentionally NOT added to any organization

  const adminRole = await createRole(organizationId, 'Admin Role', ['admin']);
  await assignRole(admin.id, adminRole);
  const memberRole = await createRole(organizationId, 'Member Role', ['events:read']);
  await assignRole(member.id, memberRole);

  return {
    organizationId,
    adminToken: admin.token,
    memberToken: member.token,
    pendingUserId: pending.id,
  };
}

let app: FastifyInstance;
let seedData: Seed;

const auth = (token: string) => ({ 'x-token': token });

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

beforeEach(async () => {
  await resetDatabase();
  seedData = await seed();
});

afterAll(async () => {
  await app.close();
});

describe('Pending Users API', () => {
  describe('GET /api/v1/users/pending', () => {
    it('returns 401 without a token', async () => {
      const response = await app.inject({ method: 'GET', url: '/api/v1/users/pending' });
      expect(response.statusCode).toBe(401);
    });

    it('returns 403 without user-management:read', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/users/pending',
        headers: auth(seedData.memberToken),
      });
      expect(response.statusCode).toBe(403);
    });

    it('lists users with no organization membership', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/users/pending',
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(200);
      const pending = response.json() as { id: string; name: string; email: string }[];
      expect(pending.length).toBe(1);
      expect(pending[0].id).toBe(seedData.pendingUserId);
      expect(pending[0].name).toBe('Pending User');
      expect(pending[0].email).toContain('@example.com');
    });

    it('excludes users that are already members of an organization', async () => {
      // Approve the pending user first
      await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.adminToken),
        payload: { userId: seedData.pendingUserId },
      });
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/users/pending',
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([]);
    });
  });

  describe('POST /api/v1/organizations/:organizationId/members', () => {
    it('adds a pending user to the organization', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.adminToken),
        payload: { userId: seedData.pendingUserId },
      });
      expect(response.statusCode).toBe(201);

      // Verify the user now appears in the org users list
      const usersResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/users?page=0&limit=50`,
        headers: auth(seedData.adminToken),
      });
      const users = usersResponse.json() as { items: { id: string }[] };
      expect(users.items.find(u => u.id === seedData.pendingUserId)).toBeDefined();
    });

    it('is idempotent (adding the same user twice does not error)', async () => {
      await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.adminToken),
        payload: { userId: seedData.pendingUserId },
      });
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.adminToken),
        payload: { userId: seedData.pendingUserId },
      });
      expect(response.statusCode).toBe(201);
    });

    it('returns 400 when userId is missing', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.adminToken),
        payload: {},
      });
      expect(response.statusCode).toBe(400);
    });

    it('returns 404 for a non-existent user', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.adminToken),
        payload: { userId: randomUUID() },
      });
      expect(response.statusCode).toBe(404);
    });

    it('returns 403 without user-management:write', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.memberToken),
        payload: { userId: seedData.pendingUserId },
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('DELETE /api/v1/organizations/:organizationId/members/:userId', () => {
    it('removes a user from the organization', async () => {
      // Add the pending user first
      await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/members`,
        headers: auth(seedData.adminToken),
        payload: { userId: seedData.pendingUserId },
      });
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/members/${seedData.pendingUserId}`,
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(200);

      // The user should be back in the pending list
      const pendingResponse = await app.inject({
        method: 'GET',
        url: '/api/v1/users/pending',
        headers: auth(seedData.adminToken),
      });
      const pending = pendingResponse.json() as { id: string }[];
      expect(pending.find(u => u.id === seedData.pendingUserId)).toBeDefined();
    });

    it('returns 404 when the user is not a member', async () => {
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/members/${seedData.pendingUserId}`,
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(404);
    });

    it('returns 403 without user-management:write', async () => {
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/members/${seedData.pendingUserId}`,
        headers: auth(seedData.memberToken),
      });
      expect(response.statusCode).toBe(403);
    });
  });
});
