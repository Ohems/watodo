import type { FastifyReply, FastifyRequest } from 'fastify';
import { getAuth } from '../middleware/auth.js';
import {
  organizationParamsSchema,
  organizationUpdateSchema,
  organizationUserParamsSchema,
  tableQuerySchema,
} from '../schemas/index.js';
import {
  addMemberToOrganization,
  getOrganizationForUser,
  getOrganizationUser,
  listOrganizationsForUser,
  listOrganizationUsers,
  listPendingUsers,
  removeMemberFromOrganization,
  updateOrganization,
} from '../services/organization-service.js';

export async function listMyOrganizationsHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const auth = getAuth(request);
  if (!auth) {
    return reply.status(401).send({ error: 'Not authenticated!' });
  }
  const organizations = await listOrganizationsForUser(auth.user.id);
  return reply.status(200).send(organizations);
}

export async function getOrganizationHandler(
  request: FastifyRequest<{ Params: { organizationId: string } }>,
  reply: FastifyReply,
): Promise<void> {
  const auth = getAuth(request);
  if (!auth) {
    return reply.status(401).send({ error: 'Not authenticated!' });
  }
  const { organizationId } = organizationParamsSchema.parse(request.params);
  const organization = await getOrganizationForUser(organizationId, auth.user.id);
  return reply.status(200).send(organization);
}

export async function updateOrganizationHandler(
  request: FastifyRequest<{ Params: { organizationId: string } }>,
  reply: FastifyReply,
): Promise<void> {
  const auth = getAuth(request);
  if (!auth) {
    return reply.status(401).send({ error: 'Not authenticated!' });
  }
  const { organizationId } = organizationParamsSchema.parse(request.params);
  const data = organizationUpdateSchema.parse(request.body);
  const organization = await updateOrganization(organizationId, auth.user.id, data);
  return reply.status(200).send(organization);
}

export async function listOrganizationUsersHandler(
  request: FastifyRequest<{ Params: { organizationId: string }; Querystring: unknown }>,
  reply: FastifyReply,
): Promise<void> {
  const auth = getAuth(request);
  if (!auth) {
    return reply.status(401).send({ error: 'Not authenticated!' });
  }
  const { organizationId } = organizationParamsSchema.parse(request.params);
  const query = tableQuerySchema.parse(request.query);
  const result = await listOrganizationUsers(organizationId, query);
  return reply.status(200).send(result);
}

export async function getOrganizationUserHandler(
  request: FastifyRequest<{ Params: { organizationId: string; userId: string } }>,
  reply: FastifyReply,
): Promise<void> {
  const auth = getAuth(request);
  if (!auth) {
    return reply.status(401).send({ error: 'Not authenticated!' });
  }
  const { organizationId, userId } = organizationUserParamsSchema.parse(request.params);
  const user = await getOrganizationUser(organizationId, userId);
  return reply.status(200).send(user);
}

export async function listPendingUsersHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const users = await listPendingUsers();
  return reply.status(200).send(users);
}

export async function addOrganizationMemberHandler(
  request: FastifyRequest<{ Params: { organizationId: string }; Body: unknown }>,
  reply: FastifyReply,
): Promise<void> {
  const { organizationId } = organizationParamsSchema.parse(request.params);
  const body = request.body as { userId?: string } | undefined;
  if (!body?.userId) {
    return reply.status(400).send({ error: 'userId is required!' });
  }
  await addMemberToOrganization(organizationId, body.userId);
  return reply.status(201).send({ success: true });
}

export async function removeOrganizationMemberHandler(
  request: FastifyRequest<{ Params: { organizationId: string; userId: string } }>,
  reply: FastifyReply,
): Promise<void> {
  const { organizationId, userId } = organizationUserParamsSchema.parse(request.params);
  await removeMemberFromOrganization(organizationId, userId);
  return reply.status(200).send({ success: true });
}
