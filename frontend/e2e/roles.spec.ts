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
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: mockAssignments[0] });
  });
  // Role 1 (Admin) has one assignment; every other role has none, so the
  // assigned user stays available in the assignment dropdown of other roles.
  await page.route(`**/api/v1/organizations/${ORG_ID}/roles/1/assignments`, route => {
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
      // Exact match: "Admin" is also a substring of the permission badge
      // "admin (full access)" and the description "Full administrative access".
      await expect(page.getByText('Admin', { exact: true })).toBeVisible();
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

      // Expand the Admin role via its name button and scope the assertions to
      // its card: collapsed cards keep their content mounted (display: none),
      // and the NavBar also shows the current user's name.
      const adminCard = page
        .getByRole('button', { name: 'Admin', exact: true })
        .locator('..')
        .locator('..');
      await page.getByRole('button', { name: 'Admin', exact: true }).click();
      await expect(adminCard.getByText('Assigned users')).toBeVisible();
      await expect(adminCard.getByText('Test User')).toBeVisible();
      await expect(adminCard.getByText('test@example.com')).toBeVisible();
    });
  });

  test.describe('permission levels', () => {
    test('admin sees the Add role button', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByRole('button', { name: 'Add role' })).toBeVisible();
    });

    test('user with role-management read and write sees the Add role button', async ({ page }) => {
      await mockCommonApis(
        page,
        userWithPermissions(['role-management:read', 'role-management:write']),
        [testOrg],
      );
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByRole('button', { name: 'Add role' })).toBeVisible();
    });

    test('user with only role-management:write cannot view the page', async ({ page }) => {
      await mockCommonApis(page, userWithPermissions(['role-management:write']), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      // Write does not imply read: viewing roles requires role-management:read
      // (the backend rejects the roles list for this user as well).
      await expect(page.getByText('You do not have permission to view roles.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add role' })).toHaveCount(0);
    });

    test('user with role-management:read sees roles but no Add button', async ({ page }) => {
      await mockCommonApis(page, userWithPermissions(['role-management:read']), [testOrg]);
      await mockRolesApis(page);
      await gotoApp(page, '/organization/roles');

      await expect(page.getByText('Admin', { exact: true })).toBeVisible();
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
      await mockRolesApis(page);
      // Registered after mockRolesApis so this handler sees the POST first;
      // an earlier registration would be shadowed by the catch-all mock.
      const captured = await interceptMutation(
        page,
        `**/api/v1/organizations/${ORG_ID}/roles`,
        'POST',
        { ...mockRoles[0], id: 3, name: 'New Role' },
      );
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

      // Expand the Event Manager role (role 2, which has no assignments yet)
      // and scope to its card: collapsed cards keep their content mounted.
      const managerCard = page
        .getByRole('button', { name: 'Event Manager', exact: true })
        .locator('..')
        .locator('..');
      await page.getByRole('button', { name: 'Event Manager', exact: true }).click();
      await expect(managerCard.getByText('Assigned users')).toBeVisible();

      // Select a user and assign. The NavBar organisation selector is also a
      // combobox, so target the assignment select by its placeholder.
      await managerCard.getByPlaceholder('Select a user...').click();
      await page.getByRole('option', { name: 'Test User' }).click();
      await managerCard.getByRole('button', { name: 'Assign', exact: true }).click();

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
      // Exact match: the menu also contains a "Work Roles" item.
      await expect(page.getByRole('menuitem', { name: 'Roles', exact: true })).toBeVisible();
    });
  });
});
