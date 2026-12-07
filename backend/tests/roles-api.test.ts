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
  adminUserId: string;
  adminToken: string;
  memberUserId: string;
  memberToken: string;
  plainUserId: string;
  plainToken: string;
  otherOrgId: string;
}

async function seed(): Promise<Seed> {
  const organizationId = await createOrganization(`Roles Test Org ${randomUUID()}`);
  const otherOrgId = await createOrganization(`Other Org ${randomUUID()}`);

  const admin = await createUser('Admin User');
  const member = await createUser('Member User');
  const plain = await createUser('Plain User');
  for (const user of [admin, member, plain]) {
    await addUserToOrganization(user.id, organizationId);
  }

  const adminRole = await createRole(organizationId, 'Admin Role', ['admin']);
  await assignRole(admin.id, adminRole);

  const readRole = await createRole(organizationId, 'Read Role', ['role-management:read']);
  await assignRole(member.id, readRole);

  return {
    organizationId,
    adminUserId: admin.id,
    adminToken: admin.token,
    memberUserId: member.id,
    memberToken: member.token,
    plainUserId: plain.id,
    plainToken: plain.token,
    otherOrgId,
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

describe('Roles API', () => {
  describe('GET /api/v1/organizations/:organizationId/roles', () => {
    it('returns 401 without a token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
      });
      expect(response.statusCode).toBe(401);
    });

    it('returns 403 without role-management:read', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.plainToken),
      });
      expect(response.statusCode).toBe(403);
    });

    it('lists roles with their permission codes for a user with role-management:read', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.memberToken),
      });
      expect(response.statusCode).toBe(200);
      const roles = response.json() as {
        id: number;
        name: string;
        description: string;
        organizationId: string;
        permissions: string[];
        createdAt: string;
        updatedAt: string;
      }[];
      expect(roles.length).toBe(2);
      const adminRole = roles.find(r => r.name === 'Admin Role');
      expect(adminRole).toBeDefined();
      expect(adminRole?.permissions).toEqual(['admin']);
      expect(adminRole?.organizationId).toBe(seedData.organizationId);
      expect(typeof adminRole?.createdAt).toBe('string');
      const readRole = roles.find(r => r.name === 'Read Role');
      expect(readRole?.permissions).toEqual(['role-management:read']);
    });

    it('returns 404 for a non-existent organization', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${randomUUID()}/roles`,
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(404);
    });

    it('does not list roles from another organization', async () => {
      await createRole(seedData.otherOrgId, 'Other Org Role', ['events:read']);
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.adminToken),
      });
      const roles = response.json() as { name: string }[];
      expect(roles.find(r => r.name === 'Other Org Role')).toBeUndefined();
    });
  });

  describe('POST /api/v1/organizations/:organizationId/roles', () => {
    it('creates a role with permissions and returns it with camelCase fields', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.adminToken),
        payload: {
          name: 'Event Manager',
          description: 'Can manage events',
          permissions: ['events:read', 'events:write'],
        },
      });
      expect(response.statusCode).toBe(201);
      const role = response.json() as {
        id: number;
        name: string;
        description: string;
        organizationId: string;
        permissions: string[];
        createdAt: string;
        updatedAt: string;
      };
      expect(role.name).toBe('Event Manager');
      expect(role.description).toBe('Can manage events');
      expect(role.permissions).toEqual(expect.arrayContaining(['events:read', 'events:write']));
      expect(role.organizationId).toBe(seedData.organizationId);
      expect(typeof role.createdAt).toBe('string');
      expect(typeof role.updatedAt).toBe('string');
    });

    it('creates a role without permissions', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.adminToken),
        payload: { name: 'Empty Role' },
      });
      expect(response.statusCode).toBe(201);
      expect((response.json() as { permissions: string[] }).permissions).toEqual([]);
    });

    it('returns 400 for an unknown permission code', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.adminToken),
        payload: { name: 'Broken', permissions: ['not-a-real-permission'] },
      });
      expect(response.statusCode).toBe(400);
    });

    it('returns 400 when name is missing', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.adminToken),
        payload: { permissions: [] },
      });
      expect(response.statusCode).toBe(400);
    });

    it('returns 403 without role-management:write', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.memberToken),
        payload: { name: 'Nope' },
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('PATCH /api/v1/organizations/:organizationId/roles/:roleId', () => {
    it('updates the role name and permissions', async () => {
      const roleId = await createRole(seedData.organizationId, 'Old Name', ['events:read']);
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}`,
        headers: auth(seedData.adminToken),
        payload: { name: 'New Name', permissions: ['events:write', 'team-management:read'] },
      });
      expect(response.statusCode).toBe(200);
      const role = response.json() as { name: string; permissions: string[] };
      expect(role.name).toBe('New Name');
      expect(role.permissions).toEqual(
        expect.arrayContaining(['events:write', 'team-management:read']),
      );
      expect(role.permissions).not.toContain('events:read');
    });

    it('updates only the description when only description is given', async () => {
      const roleId = await createRole(seedData.organizationId, 'Keep Name', ['events:read']);
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}`,
        headers: auth(seedData.adminToken),
        payload: { description: 'New description' },
      });
      expect(response.statusCode).toBe(200);
      const role = response.json() as { name: string; description: string; permissions: string[] };
      expect(role.name).toBe('Keep Name');
      expect(role.description).toBe('New description');
      expect(role.permissions).toEqual(['events:read']);
    });

    it('returns 404 for a role in another organization', async () => {
      const otherRoleId = await createRole(seedData.otherOrgId, 'Other Role', ['events:read']);
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${otherRoleId}`,
        headers: auth(seedData.adminToken),
        payload: { name: 'Hijacked' },
      });
      expect(response.statusCode).toBe(404);
    });

    it('returns 403 without role-management:write', async () => {
      const roleId = await createRole(seedData.organizationId, 'Some Role', ['events:read']);
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}`,
        headers: auth(seedData.memberToken),
        payload: { name: 'Nope' },
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('DELETE /api/v1/organizations/:organizationId/roles/:roleId', () => {
    it('deletes a role and its assignments', async () => {
      const roleId = await createRole(seedData.organizationId, 'To Delete', ['events:read']);
      await assignRole(seedData.plainUserId, roleId);

      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}`,
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(200);

      const listResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles`,
        headers: auth(seedData.adminToken),
      });
      const roles = listResponse.json() as { id: number }[];
      expect(roles.find(r => r.id === roleId)).toBeUndefined();
    });

    it('returns 404 for a non-existent role', async () => {
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/99999`,
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(404);
    });

    it('returns 403 without role-management:write', async () => {
      const roleId = await createRole(seedData.organizationId, 'Protected', ['events:read']);
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}`,
        headers: auth(seedData.memberToken),
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('GET /api/v1/organizations/:organizationId/roles/:roleId/assignments', () => {
    it('lists assignments with userName and userEmail in camelCase', async () => {
      const roleId = await createRole(seedData.organizationId, 'Assignable', ['events:read']);
      await assignRole(seedData.plainUserId, roleId);

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.memberToken),
      });
      expect(response.statusCode).toBe(200);
      const assignments = response.json() as {
        id: number;
        userId: string;
        roleId: number;
        teamId: string | null;
        userName: string;
        userEmail: string;
        createdAt: string;
      }[];
      expect(assignments.length).toBe(1);
      expect(assignments[0].userId).toBe(seedData.plainUserId);
      expect(assignments[0].userName).toBe('Plain User');
      expect(typeof assignments[0].userEmail).toBe('string');
      expect(assignments[0].userEmail).toContain('@example.com');
      expect(assignments[0].roleId).toBe(roleId);
      expect(assignments[0].teamId).toBeNull();
      expect(typeof assignments[0].createdAt).toBe('string');
    });

    it('returns 403 without role-management:read', async () => {
      const roleId = await createRole(seedData.organizationId, 'Some Role', ['events:read']);
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.plainToken),
      });
      expect(response.statusCode).toBe(403);
    });

    it('returns 404 for a non-existent role', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/99999/assignments`,
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(404);
    });
  });

  describe('POST /api/v1/organizations/:organizationId/roles/:roleId/assignments', () => {
    it('assigns a role to an organization member and returns camelCase fields', async () => {
      const roleId = await createRole(seedData.organizationId, 'To Assign', ['events:read']);
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.adminToken),
        payload: { userId: seedData.plainUserId },
      });
      expect(response.statusCode).toBe(201);
      const assignment = response.json() as {
        id: number;
        userId: string;
        roleId: number;
        userName: string;
        userEmail: string;
      };
      expect(assignment.userId).toBe(seedData.plainUserId);
      expect(assignment.roleId).toBe(roleId);
      expect(assignment.userName).toBe('Plain User');
      expect(typeof assignment.userEmail).toBe('string');
    });

    it('returns 400 when the user is not a member of the organization', async () => {
      const roleId = await createRole(seedData.organizationId, 'Some Role', ['events:read']);
      const outsider = await createUser('Outsider');
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.adminToken),
        payload: { userId: outsider.id },
      });
      expect(response.statusCode).toBe(400);
    });

    it('returns 404 for a non-existent user', async () => {
      const roleId = await createRole(seedData.organizationId, 'Some Role', ['events:read']);
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.adminToken),
        payload: { userId: randomUUID() },
      });
      expect(response.statusCode).toBe(404);
    });

    it('returns 400 when the user already has the role', async () => {
      const roleId = await createRole(seedData.organizationId, 'Dupe Role', ['events:read']);
      await assignRole(seedData.plainUserId, roleId);
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.adminToken),
        payload: { userId: seedData.plainUserId },
      });
      expect(response.statusCode).toBe(400);
    });

    it('returns 403 without role-management:write', async () => {
      const roleId = await createRole(seedData.organizationId, 'Some Role', ['events:read']);
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.memberToken),
        payload: { userId: seedData.plainUserId },
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('DELETE /api/v1/organizations/:organizationId/roles/:roleId/assignments/:assignmentId', () => {
    it('removes a role assignment', async () => {
      const roleId = await createRole(seedData.organizationId, 'Removable', ['events:read']);
      await assignRole(seedData.plainUserId, roleId);

      const listResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.adminToken),
      });
      const assignments = listResponse.json() as { id: number }[];
      expect(assignments.length).toBe(1);

      const deleteResponse = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments/${assignments[0].id}`,
        headers: auth(seedData.adminToken),
      });
      expect(deleteResponse.statusCode).toBe(200);

      const afterResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.adminToken),
      });
      expect((afterResponse.json() as unknown[]).length).toBe(0);
    });

    it('returns 404 for a non-existent assignment', async () => {
      const roleId = await createRole(seedData.organizationId, 'Some Role', ['events:read']);
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments/99999`,
        headers: auth(seedData.adminToken),
      });
      expect(response.statusCode).toBe(404);
    });

    it('returns 403 without role-management:write', async () => {
      const roleId = await createRole(seedData.organizationId, 'Some Role', ['events:read']);
      await assignRole(seedData.plainUserId, roleId);
      const listResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments`,
        headers: auth(seedData.adminToken),
      });
      const assignments = listResponse.json() as { id: number }[];
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/v1/organizations/${seedData.organizationId}/roles/${roleId}/assignments/${assignments[0].id}`,
        headers: auth(seedData.memberToken),
      });
      expect(response.statusCode).toBe(403);
    });
  });
});
