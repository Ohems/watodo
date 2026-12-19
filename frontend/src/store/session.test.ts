import { beforeEach, describe, expect, it } from 'vitest';
import { organizationsApi } from '../api/index.js';
import { type MockApi, mockApi } from '../test/api-mock.js';
import { createTestStore } from '../test/test-utils.js';
import type { Organization } from '../types/index.js';
import { deleteCurrentUser, logout } from './session.js';

const orgA: Organization = {
  id: 'org-a',
  name: 'Org A',
  description: '',
  defaultTimezone: 'UTC',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('session thunks', () => {
  let mock: MockApi;

  beforeEach(() => {
    mock = mockApi();
    localStorage.clear();
  });

  it('logout calls the server via POST and resets the cached API state', async () => {
    mock.on('POST', '/api/v1/auth/logout', {});
    const store = createTestStore();
    await store.dispatch(
      organizationsApi.util.upsertQueryData('getMyOrganizations', undefined, [orgA]),
    );
    expect(organizationsApi.endpoints.getMyOrganizations.select()(store.getState()).data).toEqual([
      orgA,
    ]);

    await store.dispatch(logout());

    expect(mock.callCount('POST', '/api/v1/auth/logout')).toBe(1);
    expect(
      organizationsApi.endpoints.getMyOrganizations.select()(store.getState()).data,
    ).toBeUndefined();
  });

  it('logout still resets the local state when the server call fails', async () => {
    mock.on('POST', '/api/v1/auth/logout', { error: 'Server error' }, 500);
    const store = createTestStore();

    await store.dispatch(logout());

    expect(mock.callCount('POST', '/api/v1/auth/logout')).toBe(1);
  });

  it('deleteCurrentUser deletes the account and resets the cached API state', async () => {
    mock.on('DELETE', '/api/v1/users/@me', {});
    const store = createTestStore();
    await store.dispatch(
      organizationsApi.util.upsertQueryData('getMyOrganizations', undefined, [orgA]),
    );

    await store.dispatch(deleteCurrentUser());

    expect(mock.callCount('DELETE', '/api/v1/users/@me')).toBe(1);
    expect(
      organizationsApi.endpoints.getMyOrganizations.select()(store.getState()).data,
    ).toBeUndefined();
  });

  it('deleteCurrentUser rejects when the server call fails', async () => {
    mock.on('DELETE', '/api/v1/users/@me', { error: 'Server error' }, 500);
    const store = createTestStore();

    const action = await store.dispatch(deleteCurrentUser());

    expect(deleteCurrentUser.rejected.match(action)).toBe(true);
    expect(mock.callCount('DELETE', '/api/v1/users/@me')).toBe(1);
  });
});
