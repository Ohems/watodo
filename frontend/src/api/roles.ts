import type {
  RoleAssignment,
  RoleAssignmentInput,
  RolePush,
  RoleUpdate,
  RoleWithPermissions,
} from '../types/index.js';
import { api } from './base.js';

export const rolesApi = api.injectEndpoints({
  endpoints: build => ({
    getRoles: build.query<RoleWithPermissions[], string>({
      query: organizationId => `/api/v1/organizations/${organizationId}/roles`,
      providesTags: ['Role'],
    }),
    createRole: build.mutation<RoleWithPermissions, { organizationId: string; data: RolePush }>({
      query: ({ organizationId, data }) => ({
        url: `/api/v1/organizations/${organizationId}/roles`,
        method: 'POST',
        body: data,
      }),
      invalidatesTags: ['Role'],
    }),
    updateRole: build.mutation<
      RoleWithPermissions,
      { organizationId: string; roleId: number; data: RoleUpdate }
    >({
      query: ({ organizationId, roleId, data }) => ({
        url: `/api/v1/organizations/${organizationId}/roles/${roleId}`,
        method: 'PATCH',
        body: data,
      }),
      invalidatesTags: ['Role'],
    }),
    deleteRole: build.mutation<void, { organizationId: string; roleId: number }>({
      query: ({ organizationId, roleId }) => ({
        url: `/api/v1/organizations/${organizationId}/roles/${roleId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Role'],
    }),
    getRoleAssignments: build.query<RoleAssignment[], { organizationId: string; roleId: number }>({
      query: ({ organizationId, roleId }) =>
        `/api/v1/organizations/${organizationId}/roles/${roleId}/assignments`,
      providesTags: (_result, _error, { roleId }) => [{ type: 'Role', id: roleId }],
    }),
    assignRole: build.mutation<
      RoleAssignment,
      { organizationId: string; roleId: number; data: RoleAssignmentInput }
    >({
      query: ({ organizationId, roleId, data }) => ({
        url: `/api/v1/organizations/${organizationId}/roles/${roleId}/assignments`,
        method: 'POST',
        body: data,
      }),
      invalidatesTags: (_result, _error, { roleId }) => [{ type: 'Role', id: roleId }, 'Role'],
    }),
    unassignRole: build.mutation<
      void,
      { organizationId: string; roleId: number; assignmentId: number }
    >({
      query: ({ organizationId, roleId, assignmentId }) => ({
        url: `/api/v1/organizations/${organizationId}/roles/${roleId}/assignments/${assignmentId}`,
        method: 'DELETE',
      }),
      invalidatesTags: (_result, _error, { roleId }) => [{ type: 'Role', id: roleId }, 'Role'],
    }),
  }),
});

export const {
  useGetRolesQuery,
  useCreateRoleMutation,
  useUpdateRoleMutation,
  useDeleteRoleMutation,
  useGetRoleAssignmentsQuery,
  useAssignRoleMutation,
  useUnassignRoleMutation,
} = rolesApi;
