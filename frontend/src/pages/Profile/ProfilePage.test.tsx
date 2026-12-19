import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { organizationsApi } from '../../api/index.js';
import i18n from '../../i18n/index.js';
import { type MockApi, mockApi } from '../../test/api-mock.js';
import { createTestStore, renderWithProviders } from '../../test/test-utils.js';
import type { Organization, User, UserSelfUpdate } from '../../types/index.js';
import ProfilePage from './ProfilePage.js';

const mockUser: User = {
  id: 'u1',
  name: 'Alice',
  email: 'alice@example.com',
  description: 'About Alice',
  phoneNumber: '+358401234567',
  language: 'en-GB',
  weekStart: 'sunday',
  dateFormat: 'ymd',
  timeFormat: '24h',
  permissions: [],
  state: 'active',
  isEmployed: false,
  isSuspended: false,
  isBlocked: false,
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
};

const mockOrganization: Organization = {
  id: 'org-1',
  name: 'Test Org',
  description: 'A test organization',
  defaultTimezone: 'UTC',
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
};

interface ProfileRoutes {
  currentUser: User;
}

/** Registers the routes the profile page needs; mutations update the served user. */
function mockProfileRoutes(mock: MockApi, state: ProfileRoutes) {
  mock.on('GET', '/api/v1/users/@me', () => state.currentUser);
  mock.on('PATCH', '/api/v1/users/@me', () => {
    const body = mock.lastBody('PATCH', '/api/v1/users/@me') as UserSelfUpdate;
    state.currentUser = {
      ...state.currentUser,
      name: body.name ?? state.currentUser.name,
      email: body.email ?? state.currentUser.email,
      description: body.description ?? state.currentUser.description,
      phoneNumber:
        body.phoneNumber === undefined ? state.currentUser.phoneNumber : body.phoneNumber,
    };
    return state.currentUser;
  });
  mock.on('GET', '/api/v1/organizations', [mockOrganization]);
  mock.on('GET', '/api/v1/instance-config', {
    multiOrg: false,
    attachmentsEnabled: false,
    demoMode: false,
    autoApproveUsers: false,
  });
  mock.on('GET', `/api/v1/organizations/${mockOrganization.id}/my/work-roles`, []);
  mock.on('GET', `/api/v1/organizations/${mockOrganization.id}/my/certifications`, []);
  mock.on('GET', `/api/v1/organizations/${mockOrganization.id}/work-roles/all`, []);
  mock.on('GET', `/api/v1/organizations/${mockOrganization.id}/certifications/all`, []);
  mock.on(
    'GET',
    `/api/v1/organizations/${mockOrganization.id}/users/${mockUser.id}/event-assignments`,
    {
      items: [],
      total: 0,
      page: 0,
      limit: 5,
    },
  );
}

async function renderPage(initialEntry = '/profile') {
  const store = createTestStore();
  // The page reads the active organization from the RTK Query cache, but no
  // rendered component subscribes to the organizations query, so initiate it
  // explicitly before rendering.
  await store.dispatch(organizationsApi.endpoints.getMyOrganizations.initiate()).unwrap();
  return renderWithProviders(<ProfilePage />, { store, route: initialEntry });
}

describe('ProfilePage', () => {
  let mock: MockApi;
  let state: ProfileRoutes;

  beforeEach(() => {
    mock = mockApi();
    localStorage.clear();
    void i18n.changeLanguage('en-GB');
    state = { currentUser: mockUser };
    mockProfileRoutes(mock, state);
  });

  it('shows the personal information of the current user', async () => {
    await renderPage();

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Personal information' })).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText('+358401234567')).toBeInTheDocument();
    expect(screen.getByText('About Alice')).toBeInTheDocument();
  });

  it('saves edited personal information', async () => {
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Alice Cooper' } });
    fireEvent.change(screen.getByLabelText('Phone number'), {
      target: { value: '+35845123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mock.lastBody('PATCH', '/api/v1/users/@me')).toEqual({
        name: 'Alice Cooper',
        email: 'alice@example.com',
        description: 'About Alice',
        phoneNumber: '+35845123456',
      });
    });
    expect(await screen.findByText('Alice Cooper')).toBeInTheDocument();
  });

  it('clears the phone number when the field is emptied', async () => {
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mock.lastBody('PATCH', '/api/v1/users/@me')).toEqual({
        name: 'Alice',
        email: 'alice@example.com',
        description: 'About Alice',
        phoneNumber: null,
      });
    });
  });

  it('shows an error when saving fails', async () => {
    mock.on(
      'PATCH',
      '/api/v1/users/@me',
      { error: 'A user with this email address already exists!' },
      400,
    );
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('A user with this email address already exists!'),
    ).toBeInTheDocument();
  });

  it('shows a translatable field error and does not save when validation fails', async () => {
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '0401234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Phone number must include the country code (e.g. +358401234567)'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Phone number')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(mock.callCount('PATCH', '/api/v1/users/@me')).toBe(0);
    // The form stays in editing mode so the field can be corrected.
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('shows field errors for an empty name and an invalid email', async () => {
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(mock.callCount('PATCH', '/api/v1/users/@me')).toBe(0);
  });

  it('clears the field error when the field is corrected', async () => {
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '0401234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Phone number must include the country code (e.g. +358401234567)'),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '+35845123456' } });
    expect(
      screen.queryByText('Phone number must include the country code (e.g. +358401234567)'),
    ).not.toBeInTheDocument();
  });

  it('shows the backend error message when a failure slips past the frontend validation', async () => {
    mock.on('PATCH', '/api/v1/users/@me', { error: 'Validation error' }, 400);
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Validation error');
    expect(screen.queryByText('Name is required')).not.toBeInTheDocument();
  });

  it('discards the changes when editing is cancelled', async () => {
    await renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(mock.callCount('PATCH', '/api/v1/users/@me')).toBe(0);
  });
});
