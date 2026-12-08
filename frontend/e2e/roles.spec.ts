import { expect, test } from '@playwright/test';
import {
  adminUser,
  createOrganization,
  gotoApp,
  interceptMutation,
  mockCommonApis,
  mockUserList,
  ORG_ID,
  regularUser,
  userWithPermissions,
} from './helpers.js';

const testOrg = createOrganization();

const mockRoles = [
  {
    id: 1,
    name: 'Admin',
    description: 'Full administrative access',
    organizationId: ORG_ID,
    permissions: ['admin'],
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Event Manager',
    description: 'Can manage events',
    organizationId: ORG_ID,
    permissions: ['events:read', 'events:write'],
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockAssignments = [
  {
    id: 1,
    userId: 'user-1',
    roleId: 1,
    teamId: null,
    userName: 'Test User',
    userEmail: 'test@example.com',
    createdAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockUsers = [{ id: 'user-1', name: 'Test User', hasAbsence: false, assignmentCount: 0 }];

/** Mocks the roles endpoints for the organization. */
async function mockRolesApis(page: import('@playwright/test').Page) {
  await page.route(`**/api/v1/organizations/${ORG_ID}/roles`, route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: mockRoles });
    }
    return route.fulfill({ json: mockRoles[0] });
  });
  await page.route(`**/api/v1/organizations/${ORG_ID}/roles/*/assignments`, route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: mockAssignments });
    }
    return route.fulfill({ json: mockAssignments[0] });
  });
  await page.route(`**/api/v1/organizations/${ORG_ID}/roles/*`, route => {
    if (route.request().method() === 'PATCH') {
      return route.fulfill({ json: mockRoles[1] });
    }
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ json: { success: true } });
    }
    return route.fulfill({ json: mockRoles[0] });
  });
  await mockUserList(page, mockUsers);
}

test.describe('Roles page', () => {
  test.describe('data display', () => {
    test('admin sees the roles list with permission badges', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByRole('heading', { name: 'Roles' })).toBeVisible();
      await expect(page.getByText('Admin')).toBeVisible();
      await expect(page.getByText('Event Manager')).toBeVisible();
      await expect(page.getByText('admin (full access)')).toBeVisible();
      await expect(page.getByText('events:read')).toBeVisible();
      await expect(page.getByText('events:write')).toBeVisible();
    });

    test('shows empty state when no roles exist', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await page.route(`**/api/v1/organizations/${ORG_ID}/roles`, route =>
        route.fulfill({ json: [] }),
      );
      await gotoApp(page, '/organization/roles');

      await expect(page.getByText('No roles yet')).toBeVisible();
    });

    test('shows assigned users when a role is expanded', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      // Click on the Admin role to expand it
      await page.getByText('Admin').first().click();
      await expect(page.getByText('Assigned users')).toBeVisible();
      await expect(page.getByText('Test User')).toBeVisible();
      await expect(page.getByText('test@example.com')).toBeVisible();
    });
  });

  test.describe('permission levels', () => {
    test('admin sees the Add role button', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByRole('button', { name: 'Add role' })).toBeVisible();
    });

    test('user with role-management:write sees the Add role button', async ({ page }) => {
      await mockCommonApis(page, userWithPermissions(['role-management:write']), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByRole('button', { name: 'Add role' })).toBeVisible();
    });

    test('user with role-management:read sees roles but no Add button', async ({ page }) => {
      await mockCommonApis(page, userWithPermissions(['role-management:read']), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByText('Admin')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add role' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    });

    test('regular user without role-management sees no access message', async ({ page }) => {
      await mockCommonApis(page, regularUser(), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByText('You do not have permission to view roles.')).toBeVisible();
    });
  });

  test.describe('editing', () => {
    test('admin can create a role and the POST endpoint is called', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      const captured = await interceptMutation(
        page,
        `**/api/v1/organizations/${ORG_ID}/roles`,
        'POST',
        { ...mockRoles[0], id: 3, name: 'New Role' },
      );
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await page.getByRole('button', { name: 'Add role' }).click();
      await expect(page.getByRole('heading', { name: 'New role' })).toBeVisible();

      await page.getByRole('textbox', { name: 'Name' }).fill('New Role');
      await page.getByRole('button', { name: 'Save' }).click();

      await expect.poll(() => captured.length).toBe(1);
      expect(captured[0].method).toBe('POST');
      expect(captured[0].body).toMatchObject({ name: 'New Role' });
    });

    test('admin can edit a role and the PATCH endpoint is called', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await mockRolesApis(page);
      const captured = await interceptMutation(
        page,
        `**/api/v1/organizations/${ORG_ID}/roles/2`,
        'PATCH',
        mockRoles[1],
      );
      await gotoApp(page, '/organization/roles');

      // Click Edit on the Event Manager role (second role)
      await page.getByRole('button', { name: 'Edit' }).nth(1).click();
      await expect(page.getByRole('heading', { name: 'Edit role' })).toBeVisible();

      const nameInput = page.getByRole('textbox', { name: 'Name' });
      await nameInput.fill('Senior Event Manager');
      await page.getByRole('button', { name: 'Save' }).click();

      await expect.poll(() => captured.length).toBe(1);
      expect(captured[0].method).toBe('PATCH');
      expect(captured[0].body).toMatchObject({ name: 'Senior Event Manager' });
    });

    test('admin can assign a user to a role', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await mockRolesApis(page);
      const captured = await interceptMutation(
        page,
        `**/api/v1/organizations/${ORG_ID}/roles/2/assignments`,
        'POST',
        mockAssignments[0],
      );
      await gotoApp(page, '/organization/roles');

      // Expand Event Manager role
      await page.getByText('Event Manager').click();
      await expect(page.getByText('Assigned users')).toBeVisible();

      // Select a user and assign
      await page.getByRole('combobox', { name: '' }).click();
      await page.getByRole('option', { name: 'Test User' }).click();
      await page.getByRole('button', { name: 'Assign' }).click();

      await expect.poll(() => captured.length).toBe(1);
      expect(captured[0].method).toBe('POST');
      expect(captured[0].body).toMatchObject({ userId: 'user-1' });
    });
  });

  test.describe('navigation', () => {
    test('Roles appears in the Organization nav menu', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/');

      await page.getByRole('button', { name: 'Organisation' }).hover();
      await expect(page.getByRole('menuitem', { name: 'Roles' })).toBeVisible();
    });
  });
});
