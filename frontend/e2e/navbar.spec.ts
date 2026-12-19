import { expect, test } from '@playwright/test';
import {
  adminUser,
  createOrganization,
  gotoApp,
  mockCommonApis,
  mockInstanceConfig,
} from './helpers.js';

const testOrg = createOrganization({ name: 'Acme Events' });
const secondOrg = createOrganization({ id: 'org-2', name: 'Beta Org' });

test.describe('NavBar', () => {
  test.describe('data display', () => {
    test('shows the logo, navigation items, user name, and organization selector', async ({
      page,
    }) => {
      await mockCommonApis(page, adminUser({ name: 'Alice' }), [testOrg, secondOrg]);
      await gotoApp(page, '/');

      // Logo
      await expect(page.getByAltText('WATODO').first()).toBeVisible();

      // Navigation items (Home and Teams are links, Events and Organization are dropdown buttons)
      await expect(page.getByRole('link', { name: 'Home' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Events' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Teams' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Organisation' })).toBeVisible();

      // User name
      await expect(page.getByText('Alice')).toBeVisible();

      // Organization selector
      await expect(page.getByRole('combobox', { name: 'Select organisation' })).toBeVisible();
    });

    test('shows the active organization in the selector', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg, secondOrg]);
      await gotoApp(page, '/');

      const orgSelect = page.getByRole('combobox', { name: 'Select organisation' });
      await expect(orgSelect).toHaveValue('Acme Events');
    });
  });

  test.describe('navigation', () => {
    test('clicking Home navigates to /', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/users');

      await page.getByRole('link', { name: 'Home' }).click();
      await expect(page).toHaveURL('/');
    });

    test('clicking Teams navigates to /teams', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/');

      await page.getByRole('link', { name: 'Teams' }).click();
      await expect(page).toHaveURL('/teams');
    });

    test('Events dropdown shows Calendar and Management links', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/');

      // Hover over Events to open dropdown
      await page.getByRole('button', { name: 'Events' }).hover();

      await expect(page.getByRole('menuitem', { name: 'Calendar' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Management' })).toBeVisible();
    });

    test('Organization dropdown shows General, Sites, Work Roles, Users links', async ({
      page,
    }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/');

      await page.getByRole('button', { name: 'Organisation' }).hover();

      await expect(page.getByRole('menuitem', { name: 'General' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Sites' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Work Roles' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Users' })).toBeVisible();
    });

    test('clicking Calendar in Events dropdown navigates to calendar', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/');

      await page.getByRole('button', { name: 'Events' }).hover();
      await page.getByRole('menuitem', { name: 'Calendar' }).click();
      await expect(page).toHaveURL('/events/calendar');
    });
  });

  test.describe('user menu', () => {
    /** The settings button contains the user avatar; find it by the avatar alt text. */
    function settingsButton(page: import('@playwright/test').Page) {
      return page.locator('header button').filter({ has: page.locator('[class*="Avatar"]') });
    }

    test('clicking the avatar opens the settings menu', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/');

      await settingsButton(page).click();

      await expect(page.getByRole('menuitem', { name: 'Profile' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Account' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Logout' })).toBeVisible();
    });

    test('clicking Profile navigates to /profile', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/');

      await settingsButton(page).click();
      await page.getByRole('menuitem', { name: 'Profile' }).click();
      await expect(page).toHaveURL('/profile');
    });

    test('clicking Account navigates to /account', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/');

      await settingsButton(page).click();
      await page.getByRole('menuitem', { name: 'Account' }).click();
      await expect(page).toHaveURL('/account');
    });

    test('clicking Logout clears the session and shows the login screen', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      // Simulate the server session with a flag instead of inspecting request
      // headers: browsers attach the auth cookie below the route interception
      // layer, so the cookie header is not reliably visible in every engine.
      // Before logout the current-user endpoint answers; afterwards it rejects
      // like the real backend does once the auth cookie is gone.
      let loggedOut = false;
      await page.route('**/api/v1/auth/logout', route => {
        loggedOut = true;
        return route.fulfill({ status: 204 });
      });
      await page.route('**/api/v1/users/@me', route => {
        if (loggedOut) {
          return route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
        }
        return route.fulfill({ json: adminUser() });
      });

      await gotoApp(page, '/');
      await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();

      await settingsButton(page).click();
      await page.getByRole('menuitem', { name: 'Logout' }).click();

      await expect(page.getByText('Sign in to continue')).toBeVisible();
    });
  });

  test.describe('organization switching', () => {
    test('switching organization updates the selector', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg, secondOrg]);
      await gotoApp(page, '/');

      const orgSelect = page.getByRole('combobox', { name: 'Select organisation' });
      await expect(orgSelect).toHaveValue('Acme Events');

      // Switch to Beta Org
      await orgSelect.click();
      await page.getByRole('option', { name: 'Beta Org' }).click();

      await expect(orgSelect).toHaveValue('Beta Org');
    });

    test('hides the organization selector in single-org mode', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg, secondOrg]);
      // Later route registrations win: force single-org mode.
      await mockInstanceConfig(page, { multiOrg: false });
      await gotoApp(page, '/');

      await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Select organisation' })).toHaveCount(0);
    });
  });
});

test.describe('Error page (404)', () => {
  test('shows error page for unknown routes when authenticated', async ({ page }) => {
    await mockCommonApis(page, adminUser(), [testOrg]);
    await gotoApp(page, '/nonexistent-route');

    await expect(page.getByRole('heading', { name: 'Oops!' })).toBeVisible();
    await expect(page.getByText(/was not found/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go Home' })).toBeVisible();
  });
});

test.describe('No Organization page', () => {
  test('shows no organization message when user has no orgs', async ({ page }) => {
    await mockCommonApis(page, adminUser(), []);
    // Mock the profile page which checks for org
    await page.route(`**/api/v1/organizations/${''}/my/work-roles`, route =>
      route.fulfill({ json: [] }),
    );
    await gotoApp(page, '/profile');

    await expect(
      page.getByText(
        'You are not a member of any organisation yet. Please contact an administrator to be added to one.',
      ),
    ).toBeVisible();
  });
});
