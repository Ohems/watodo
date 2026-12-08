import { Avatar, type MantineSize } from '@mantine/core';
import { useState } from 'react';
import { getUserAvatarUrl, useGetInstanceConfigQuery } from '../../api/index.js';

interface UserAvatarProps {
  userId: string;
  /** Display name, used for the initials fallback when no picture is set. */
  name: string;
  size?: number | MantineSize;
  /** Mantine color of the initials fallback. */
  color?: string;
}

/** Up to two initials from a display name, for the avatar fallback. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[1][0] : '')).toUpperCase();
}

/**
 * Read-only user avatar. When the instance has no S3 object storage configured
 * it renders plain initials; otherwise it loads the picture from the avatar
 * endpoint (a 302 to a signed S3 URL) and falls back to initials on 404.
 */
export default function UserAvatar({ userId, name, size = 32, color }: UserAvatarProps) {
  const { data: instanceConfig } = useGetInstanceConfigQuery();
  const [imageFailed, setImageFailed] = useState(false);
  const attachmentsEnabled = instanceConfig?.attachmentsEnabled ?? false;

  return (
    <Avatar
      src={attachmentsEnabled && !imageFailed ? getUserAvatarUrl(userId) : undefined}
      alt={name}
      size={size}
      radius="xl"
      color={color}
      onError={() => setImageFailed(true)}
    >
      {initialsOf(name)}
    </Avatar>
  );
}
