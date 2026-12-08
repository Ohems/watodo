import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/api-mock.js';
import { renderWithProviders } from '../../test/test-utils.js';
import UserAvatar, { initialsOf } from './UserAvatar.js';

function setupApi(attachmentsEnabled: boolean) {
  const api = mockApi();
  api.on('GET', '/api/v1/instance-config', {
    multiOrg: true,
    attachmentsEnabled,
    demoMode: false,
  });
  return api;
}

describe('initialsOf', () => {
  it('builds up to two initials from a display name', () => {
    expect(initialsOf('Test User')).toBe('TU');
    expect(initialsOf('Madonna')).toBe('M');
    expect(initialsOf('  jean luc picard ')).toBe('JL');
    expect(initialsOf('')).toBe('?');
  });
});

describe('UserAvatar', () => {
  it('renders initials without an image when object storage is not configured', async () => {
    setupApi(false);
    renderWithProviders(<UserAvatar userId="user-1" name="Test User" />);
    expect(await screen.findByText('TU')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('loads the picture from the avatar endpoint when storage is configured', async () => {
    setupApi(true);
    renderWithProviders(<UserAvatar userId="user-1" name="Test User" />);
    const img = await screen.findByRole('img');
    expect(img).toHaveAttribute('src', '/api/v1/users/user-1/avatar');
  });
});
