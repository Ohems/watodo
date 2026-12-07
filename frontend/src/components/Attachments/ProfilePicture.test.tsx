import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/api-mock.js';
import { renderWithProviders } from '../../test/test-utils.js';
import ProfilePicture from './ProfilePicture.js';

function setupApi(attachmentsEnabled: boolean) {
  const api = mockApi();
  api.on('GET', '/api/v1/instance-config', {
    multiOrg: true,
    attachmentsEnabled,
    demoMode: false,
  });
  return api;
}

const avatarResponse = {
  id: 'att-1',
  organizationId: null,
  entityType: 'user',
  entityId: 'user-1',
  kind: 'avatar',
  filename: 'avatar.png',
  contentType: 'image/png',
  sizeBytes: 7,
  uploadedBy: 'user-1',
  createdAt: '2025-01-01T00:00:00.000Z',
};

describe('ProfilePicture', () => {
  it('renders nothing when object storage is not configured', () => {
    setupApi(false);
    const { container } = renderWithProviders(
      <ProfilePicture userId="user-1" name="Test User" canEdit />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByText('Profile picture')).not.toBeInTheDocument();
  });

  it('points the avatar image at the avatar endpoint', async () => {
    setupApi(true);
    renderWithProviders(<ProfilePicture userId="user-1" name="Test User" canEdit />);
    const img = await screen.findByRole('img');
    expect(img).toHaveAttribute('src', '/api/v1/users/user-1/avatar?v=0');
  });

  it('does not put the long placeholder text inside the avatar', async () => {
    setupApi(true);
    renderWithProviders(<ProfilePicture userId="user-1" name="Test User" canEdit />);
    await screen.findByRole('img');
    // The sentence belongs in the caption shown only when no picture is set,
    // not inside the avatar (whose placeholder must stay short).
    expect(screen.queryByText('No profile picture set')).not.toBeInTheDocument();
  });

  it('refreshes the avatar URL after a successful upload', async () => {
    const api = setupApi(true);
    api.on('POST', '/api/v1/users/@me/profile-picture', avatarResponse, 201);
    const { container } = renderWithProviders(
      <ProfilePicture userId="user-1" name="Test User" canEdit />,
    );
    const img = await screen.findByRole('img');
    expect(img).toHaveAttribute('src', '/api/v1/users/user-1/avatar?v=0');

    const fileInput = container.querySelector('input[type="file"]');
    expect(fileInput).not.toBeNull();
    fireEvent.change(fileInput as HTMLInputElement, {
      target: { files: [new File(['png'], 'avatar.png', { type: 'image/png' })] },
    });

    await waitFor(() => {
      expect(api.callCount('POST', '/api/v1/users/@me/profile-picture')).toBe(1);
    });
    await waitFor(() => {
      expect(img).toHaveAttribute('src', '/api/v1/users/user-1/avatar?v=1');
    });
  });
});
