import type { Attachment, AttachmentEntityType } from '../types/index.js';
import { api, withQuery } from './base.js';

export interface AttachmentListParams {
  organizationId: string;
  entityType: AttachmentEntityType;
  entityId: string;
}

/** Absolute URL of an attachment download (the backend redirects to a signed S3 URL). */
export function getAttachmentDownloadUrl(attachmentId: string): string {
  return `/api/v1/attachments/${attachmentId}/download`;
}

/** Absolute URL of a user's profile picture (302 to a signed URL, or 404 when unset). */
export function getUserAvatarUrl(userId: string): string {
  return `/api/v1/users/${userId}/avatar`;
}

export const attachmentsApi = api.injectEndpoints({
  endpoints: build => ({
    getAttachments: build.query<Attachment[], AttachmentListParams>({
      query: ({ organizationId, entityType, entityId }) =>
        withQuery(`/api/v1/organizations/${organizationId}/attachments`, { entityType, entityId }),
      providesTags: (_result, _error, { entityType, entityId }) => [
        { type: 'Attachments', id: `${entityType}:${entityId}` },
      ],
    }),
    uploadAttachment: build.mutation<Attachment, AttachmentListParams & { file: File }>({
      query: ({ organizationId, entityType, entityId, file }) => {
        const formData = new FormData();
        formData.set('entityType', entityType);
        formData.set('entityId', entityId);
        formData.set('file', file);
        return {
          url: `/api/v1/organizations/${organizationId}/attachments`,
          method: 'POST',
          body: formData,
        };
      },
      invalidatesTags: (_result, _error, { entityType, entityId }) => [
        { type: 'Attachments', id: `${entityType}:${entityId}` },
      ],
    }),
    deleteAttachment: build.mutation<
      { success: boolean },
      { attachmentId: string; entityType: AttachmentEntityType; entityId: string }
    >({
      query: ({ attachmentId }) => ({
        url: `/api/v1/attachments/${attachmentId}`,
        method: 'DELETE',
      }),
      invalidatesTags: (_result, _error, { entityType, entityId }) => [
        { type: 'Attachments', id: `${entityType}:${entityId}` },
      ],
    }),
    uploadProfilePicture: build.mutation<Attachment, { file: File }>({
      query: ({ file }) => {
        const formData = new FormData();
        formData.set('file', file);
        return {
          url: '/api/v1/users/@me/profile-picture',
          method: 'POST',
          body: formData,
        };
      },
      invalidatesTags: ['CurrentUser'],
    }),
    deleteProfilePicture: build.mutation<{ success: boolean }, void>({
      query: () => ({
        url: '/api/v1/users/@me/profile-picture',
        method: 'DELETE',
      }),
      invalidatesTags: ['CurrentUser'],
    }),
  }),
});

export const {
  useGetAttachmentsQuery,
  useUploadAttachmentMutation,
  useDeleteAttachmentMutation,
  useUploadProfilePictureMutation,
  useDeleteProfilePictureMutation,
} = attachmentsApi;
