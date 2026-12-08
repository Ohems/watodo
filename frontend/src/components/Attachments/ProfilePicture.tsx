import { ActionIcon, Avatar, Group, Stack, Text, Tooltip } from '@mantine/core';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getUserAvatarUrl,
  useDeleteProfilePictureMutation,
  useGetInstanceConfigQuery,
  useUploadProfilePictureMutation,
} from '../../api/index.js';
import { initialsOf } from './UserAvatar.js';

interface ProfilePictureProps {
  userId: string;
  /** Display name, used for the initials placeholder when no picture is set. */
  name: string;
  /** Whether the current user may change this profile picture (own account). */
  canEdit: boolean;
  size?: number;
}

/**
 * Profile picture with upload/remove controls. Renders nothing when the
 * instance has no S3 object storage configured; in demo mode it shows the
 * picture read-only. The avatar endpoint 302-redirects to a signed S3 URL,
 * so the <img> simply follows it and falls back to initials on 404.
 */
export default function ProfilePicture({ userId, name, canEdit, size = 96 }: ProfilePictureProps) {
  const { t } = useTranslation();
  const { data: instanceConfig } = useGetInstanceConfigQuery();
  const [uploadProfilePicture, { isLoading: uploading }] = useUploadProfilePictureMutation();
  const [deleteProfilePicture] = useDeleteProfilePictureMutation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  // Bumped after every successful upload/delete so the avatar URL changes and
  // the browser refetches it instead of showing the cached 404/old image.
  const [version, setVersion] = useState(0);

  if (!instanceConfig?.attachmentsEnabled) return null;
  const readOnly = instanceConfig.demoMode;
  const canWrite = canEdit && !readOnly;

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setImageFailed(false);
    try {
      await uploadProfilePicture({ file }).unwrap();
      setImageFailed(false);
      setVersion(v => v + 1);
    } catch {
      setError(t('common.serverUnreachable'));
    }
  };

  return (
    <Stack gap="xs" align="flex-start">
      <Group gap="sm" wrap="nowrap">
        <Avatar
          src={imageFailed ? undefined : `${getUserAvatarUrl(userId)}?v=${version}`}
          alt={t('attachments.profilePicture')}
          size={size}
          radius="xl"
          onError={() => setImageFailed(true)}
        >
          {initialsOf(name)}
        </Avatar>
        {canWrite && (
          <Group gap="xs" wrap="nowrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={event => {
                void handleUpload(event.currentTarget.files?.[0] ?? null);
                event.currentTarget.value = '';
              }}
            />
            <Tooltip label={t('attachments.changeProfilePicture')}>
              <ActionIcon
                variant="light"
                size="lg"
                loading={uploading}
                aria-label={t('attachments.changeProfilePicture')}
                onClick={() => fileInputRef.current?.click()}
              >
                +
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t('attachments.removeProfilePicture')}>
              <ActionIcon
                variant="light"
                color="red"
                size="lg"
                aria-label={t('attachments.removeProfilePicture')}
                onClick={() => {
                  setError(null);
                  void deleteProfilePicture()
                    .unwrap()
                    .then(() => {
                      setImageFailed(false);
                      setVersion(v => v + 1);
                    });
                }}
              >
                ×
              </ActionIcon>
            </Tooltip>
          </Group>
        )}
      </Group>
      {imageFailed && (
        <Text c="dimmed" size="xs">
          {t('attachments.noProfilePicture')}
        </Text>
      )}
      {error && (
        <Text c="red" size="xs" role="alert">
          {error}
        </Text>
      )}
    </Stack>
  );
}
