import type { FastifyInstance } from 'fastify';
import {
  addOrganizationMemberHandler,
  getOrganizationHandler,
  getOrganizationUserHandler,
  listMyOrganizationsHandler,
  listOrganizationUsersHandler,
  listPendingUsersHandler,
  removeOrganizationMemberHandler,
  updateOrganizationHandler,
} from '../controllers/organization-controller.js';
import { requirePermissions } from '../middleware/auth.js';
import { PERMISSIONS } from '../permissions.js';

interface OrganizationParams {
  Params: { organizationId: string };
}

export async function organizationRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/api/v1/organizations',
    { preHandler: requirePermissions() },
    listMyOrganizationsHandler,
  );

  app.get<OrganizationParams>(
    '/api/v1/organizations/:organizationId',
    { preHandler: requirePermissions() },
    getOrganizationHandler,
  );

  app.patch<OrganizationParams>(
    '/api/v1/organizations/:organizationId',
    { preHandler: requirePermissions(PERMISSIONS.ORGANIZATION_WRITE) },
    updateOrganizationHandler,
  );

  app.get<OrganizationParams>(
    '/api/v1/organizations/:organizationId/users',
    { preHandler: requirePermissions(PERMISSIONS.ORGANIZATION_READ) },
    listOrganizationUsersHandler,
  );

  app.get<{ Params: { organizationId: string; userId: string } }>(
    '/api/v1/organizations/:organizationId/users/:userId',
    { preHandler: requirePermissions(PERMISSIONS.ORGANIZATION_READ) },
    getOrganizationUserHandler,
  );

  // Pending users: accounts with no organization membership, waiting for
  // admin approval. Visible to anyone with user-management:read.
  app.get(
    '/api/v1/users/pending',
    { preHandler: requirePermissions(PERMISSIONS.USER_MANAGEMENT_READ) },
    listPendingUsersHandler,
  );

  // Add an existing user to an organization (approve a pending user).
  app.post<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/members',
    { preHandler: requirePermissions(PERMISSIONS.USER_MANAGEMENT_WRITE) },
    addOrganizationMemberHandler,
  );

  // Remove a user from an organization.
  app.delete<{ Params: { organizationId: string; userId: string } }>(
    '/api/v1/organizations/:organizationId/members/:userId',
    { preHandler: requirePermissions(PERMISSIONS.USER_MANAGEMENT_WRITE) },
    removeOrganizationMemberHandler,
  );
}
