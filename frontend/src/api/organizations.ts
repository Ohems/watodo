import type {
  Calendar,
  CalendarPush,
  Organization,
  OrganizationUpdate,
  PendingUser,
} from '../types/index.js';
import { api, withQuery } from './base.js';

export const organizationsApi = api.injectEndpoints({
  endpoints: build => ({
    getMyOrganizations: build.query<Organization[], void>({
      query: () => '/api/v1/organizations',
      providesTags: ['Organization'],
    }),
    getOrganization: build.query<Organization, string>({
      query: organizationId => `/api/v1/organizations/${organizationId}`,
      providesTags: (_result, _error, organizationId) => [
        { type: 'Organization', id: organizationId },
      ],
    }),
    updateOrganization: build.mutation<
      Organization,
      { organizationId: string; data: OrganizationUpdate }
    >({
      query: ({ organizationId, data }) => ({
        url: `/api/v1/organizations/${organizationId}`,
        method: 'PATCH',
        body: data,
      }),
      invalidatesTags: (result, _error, { organizationId }) =>
        result ? [{ type: 'Organization', id: organizationId }, 'Organization'] : [],
    }),

    // --- Calendars ---

    getCalendars: build.query<Calendar[], string>({
      query: organizationId => withQuery('/api/v1/calendars', { organizationId }),
      providesTags: ['Calendar'],
    }),
    createCalendar: build.mutation<Calendar, CalendarPush>({
      query: data => ({ url: '/api/v1/calendars', method: 'POST', body: data }),
      invalidatesTags: ['Calendar'],
    }),

    // --- Pending users and membership ---

    getPendingUsers: build.query<PendingUser[], void>({
      query: () => '/api/v1/users/pending',
      providesTags: ['UserList'],
    }),
    addOrganizationMember: build.mutation<
      { success: boolean },
      { organizationId: string; userId: string }
    >({
      query: ({ organizationId, userId }) => ({
        url: `/api/v1/organizations/${organizationId}/members`,
        method: 'POST',
        body: { userId },
      }),
      invalidatesTags: ['UserList', 'OrganizationUsers'],
    }),
    removeOrganizationMember: build.mutation<
      { success: boolean },
      { organizationId: string; userId: string }
    >({
      query: ({ organizationId, userId }) => ({
        url: `/api/v1/organizations/${organizationId}/members/${userId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['UserList', 'OrganizationUsers'],
    }),
  }),
});

export const {
  useGetMyOrganizationsQuery,
  useGetOrganizationQuery,
  useUpdateOrganizationMutation,
  useGetCalendarsQuery,
  useCreateCalendarMutation,
  useGetPendingUsersQuery,
  useAddOrganizationMemberMutation,
  useRemoveOrganizationMemberMutation,
} = organizationsApi;
