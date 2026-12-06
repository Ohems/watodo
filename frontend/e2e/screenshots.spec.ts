import { expect, test } from '@playwright/test';
import {
  adminUser,
  createOrganization,
  gotoApp,
  mockAuthAccounts,
  mockCommonApis,
  mockEventSeriesManagement,
  mockMyWorkRolesAndCerts,
  mockNotifications,
  mockOccurrences,
  mockOrgApis,
  mockUserList,
  mockUsersList,
  ORG_ID,
  waitForAppReady,
} from './helpers.js';

// ---------------------------------------------------------------------------
// Promotional screenshots
//
// This spec navigates to the main pages of the app and captures full-page
// screenshots. The screenshots are stored in docs/public/screenshots/ and
// committed to Git; the VitePress documentation (docs/screenshots.md) embeds
// them. Run with:
//
//   npm run build -w frontend
//   npx playwright test e2e/screenshots.spec.ts --project=chromium
//
// Only the chromium project is used: the screenshots are identical across
// browsers and capturing them once keeps the suite fast.
// ---------------------------------------------------------------------------

test.skip(({ browserName }) => browserName !== 'chromium');

const SCREENSHOT_DIR = '../docs/public/screenshots';

const testOrg = createOrganization({
  name: 'Acme Events',
  description: 'We organize community events',
  defaultTimezone: 'Europe/Helsinki',
});

const testUser = adminUser({
  name: 'Alice Anderson',
  email: 'alice@example.com',
  description: 'Event coordinator',
  phoneNumber: '+358401234567',
});

// ---------------------------------------------------------------------------
// Shared mock data
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

function isoOffset(days: number, hour = 10): string {
  const d = new Date(Date.now() + days * DAY_MS);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

function makeOccurrence(partial: Record<string, unknown>) {
  return {
    occurrenceId: null,
    seriesId: 1,
    title: 'Event',
    description: null,
    isAllDay: false,
    siteId: null,
    roomId: null,
    reserveWholeSite: false,
    organizationId: ORG_ID,
    organizationName: testOrg.name,
    occurrenceStart: isoOffset(2),
    start: isoOffset(2),
    end: isoOffset(2, 18),
    isRescheduled: false,
    isCancelled: false,
    exceptionId: null,
    isParticipant: false,
    isManager: false,
    workRoleSlots: [],
    managedUnfilledCriticalSlots: [],
    ...partial,
  };
}

const mockOccurrencesData = [
  makeOccurrence({
    occurrenceId: 101,
    seriesId: 1,
    title: 'Summer Festival',
    description: 'Annual community summer event',
    occurrenceStart: isoOffset(2),
    start: isoOffset(2),
    end: isoOffset(2, 18),
    isParticipant: true,
    workRoleSlots: [
      {
        slotId: 11,
        title: 'Setup Crew',
        workRoleId: 1,
        workRoleName: 'Setup Crew',
        isCritical: true,
        assigneeCount: 1,
      },
      {
        slotId: 12,
        title: 'Kitchen Helper',
        workRoleId: 3,
        workRoleName: 'Kitchen Helper',
        isCritical: false,
        assigneeCount: 1,
      },
    ],
  }),
  makeOccurrence({
    occurrenceId: 102,
    seriesId: 2,
    title: 'Community Cleanup',
    description: 'Neighbourhood park cleanup',
    occurrenceStart: isoOffset(5),
    start: isoOffset(5, 9),
    end: isoOffset(5, 13),
    isManager: true,
    workRoleSlots: [
      {
        slotId: 21,
        title: 'Team Lead',
        workRoleId: 2,
        workRoleName: 'Security',
        isCritical: true,
        assigneeCount: 0,
      },
    ],
    managedUnfilledCriticalSlots: ['Team Lead'],
  }),
  makeOccurrence({
    occurrenceId: 103,
    seriesId: 3,
    title: 'Winter Market',
    description: '',
    occurrenceStart: isoOffset(9),
    start: isoOffset(9, 8),
    end: isoOffset(9, 16),
  }),
  makeOccurrence({
    occurrenceId: 104,
    seriesId: 4,
    title: 'Weekly Meeting',
    description: '',
    isAllDay: true,
    occurrenceStart: isoOffset(12),
    start: isoOffset(12, 0),
    end: isoOffset(12, 23),
  }),
];

const mockNotificationsData = [
  {
    id: 1,
    userId: testUser.id,
    organizationId: ORG_ID,
    organizationName: testOrg.name,
    messageKey: 'workRoleAssigned',
    params: { role: 'Setup Crew', eventTitle: 'Summer Festival' },
    isRead: false,
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 2,
    userId: testUser.id,
    organizationId: ORG_ID,
    organizationName: testOrg.name,
    messageKey: 'newEventComment',
    params: { eventTitle: 'Community Cleanup' },
    isRead: false,
    createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 3,
    userId: testUser.id,
    organizationId: null,
    organizationName: null,
    messageKey: 'welcome',
    params: {},
    isRead: true,
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  },
];

const mockSites = [
  {
    id: 'site-1',
    name: 'Main Hall',
    description: 'Central venue for large events',
    address: '123 Event Street, Helsinki',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'site-2',
    name: 'Community Center',
    description: '',
    address: '45 Park Avenue, Helsinki',
    organizationId: ORG_ID,
    createdAt: '2025-01-02T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
  },
];

const mockRooms = [
  {
    id: 'room-1',
    name: 'Conference Room A',
    description: 'Seats 50 people',
    siteId: 'site-1',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'room-2',
    name: 'Hall B',
    description: '',
    siteId: 'site-1',
    organizationId: ORG_ID,
    createdAt: '2025-01-02T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
  },
];

const mockTeams = [
  {
    id: 'team-1',
    name: 'Setup Team',
    description: 'Handles venue setup and teardown',
    organizationId: ORG_ID,
    teamLeaderId: 'user-9',
    teamLeaderName: 'Dana Leader',
    workRoles: [{ id: 1, name: 'Setup Crew' }],
    eventSeries: [{ id: 1, title: 'Summer Festival' }],
    memberCount: 3,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'team-2',
    name: 'Security Team',
    description: 'Crowd safety and access control',
    organizationId: ORG_ID,
    teamLeaderId: null,
    teamLeaderName: null,
    workRoles: [{ id: 2, name: 'Security' }],
    eventSeries: [],
    memberCount: 5,
    createdAt: '2025-01-02T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
  },
  {
    id: 'team-3',
    name: 'Catering Team',
    description: '',
    organizationId: ORG_ID,
    teamLeaderId: 'user-2',
    teamLeaderName: 'Bob Brown',
    workRoles: [{ id: 3, name: 'Kitchen Helper' }],
    eventSeries: [{ id: 2, title: 'Community Cleanup' }],
    memberCount: 4,
    createdAt: '2025-01-03T00:00:00.000Z',
    updatedAt: '2025-01-03T00:00:00.000Z',
  },
];

const mockWorkRoles = [
  {
    id: 1,
    name: 'Setup Crew',
    description: 'Sets up the venue before the event',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Security',
    description: 'Handles crowd safety and access control',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 3,
    name: 'Kitchen Helper',
    description: 'Helps prepare and serve food',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockCertifications = [
  {
    id: 1,
    name: 'First Aid',
    description: 'Basic first aid certification',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Forklift License',
    description: '',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockOrgUsers = [
  {
    id: 'user-1',
    name: 'Alice Anderson',
    email: 'alice@example.com',
    description: 'Event coordinator',
    phoneNumber: '+358401234567',
    permissions: ['admin'],
    state: 'active',
    isEmployed: true,
    isSuspended: false,
    isBlocked: false,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'user-2',
    name: 'Bob Brown',
    email: 'bob@example.com',
    description: '',
    phoneNumber: null,
    permissions: [],
    state: 'active',
    isEmployed: true,
    isSuspended: false,
    isBlocked: false,
    createdAt: '2025-01-02T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
  },
  {
    id: 'user-3',
    name: 'Charlie Clark',
    email: 'charlie@example.com',
    description: '',
    phoneNumber: '+358409876543',
    permissions: [],
    state: 'active',
    isEmployed: true,
    isSuspended: false,
    isBlocked: false,
    createdAt: '2025-01-03T00:00:00.000Z',
    updatedAt: '2025-01-03T00:00:00.000Z',
  },
];

const mockContacts = [
  ...mockOrgUsers,
  {
    id: 'user-9',
    name: 'Dana Leader',
    email: 'dana@example.com',
    description: '',
    phoneNumber: null,
    permissions: [],
    state: 'active',
    isEmployed: true,
    isSuspended: false,
    isBlocked: false,
    createdAt: '2025-01-04T00:00:00.000Z',
    updatedAt: '2025-01-04T00:00:00.000Z',
  },
];

const mockEventSeries = [
  {
    id: 1,
    title: 'Summer Festival',
    description: 'Annual community summer event',
    calendarId: 'cal-1',
    siteId: 'site-1',
    roomId: 'room-1',
    reserveWholeSite: false,
    start: isoOffset(2),
    durationMinutes: 480,
    isAllDay: false,
    timezone: 'Europe/Helsinki',
    isVisible: true,
    isPublic: false,
    rrule: null,
    recurrence: { frequency: 'yearly', interval: 1 },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    organizationId: ORG_ID,
    organizationName: testOrg.name,
    siteName: 'Main Hall',
    roomName: 'Conference Room A',
    teams: [{ id: 'team-1', name: 'Setup Team' }],
  },
  {
    id: 2,
    title: 'Community Cleanup',
    description: 'Neighbourhood park cleanup',
    calendarId: 'cal-1',
    siteId: null,
    roomId: null,
    reserveWholeSite: false,
    start: isoOffset(5, 9),
    durationMinutes: 240,
    isAllDay: false,
    timezone: 'Europe/Helsinki',
    isVisible: true,
    isPublic: true,
    rrule: null,
    recurrence: { frequency: 'weekly', interval: 1, weekdays: [6] },
    createdAt: '2025-01-02T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
    organizationId: ORG_ID,
    organizationName: testOrg.name,
    siteName: null,
    roomName: null,
    teams: [{ id: 'team-3', name: 'Catering Team' }],
  },
  {
    id: 3,
    title: 'Winter Market',
    description: '',
    calendarId: 'cal-1',
    siteId: 'site-2',
    roomId: null,
    reserveWholeSite: true,
    start: isoOffset(9, 8),
    durationMinutes: 480,
    isAllDay: false,
    timezone: 'Europe/Helsinki',
    isVisible: true,
    isPublic: false,
    rrule: null,
    recurrence: null,
    createdAt: '2025-01-03T00:00:00.000Z',
    updatedAt: '2025-01-03T00:00:00.000Z',
    organizationId: ORG_ID,
    organizationName: testOrg.name,
    siteName: 'Community Center',
    roomName: null,
    teams: [],
  },
];

const mockCalendars = [
  {
    id: 'cal-1',
    name: 'Main Calendar',
    organizationId: ORG_ID,
    defaultTimezone: 'Europe/Helsinki',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockMyWorkRoles = [
  {
    id: 10,
    workRoleId: 1,
    workRoleName: 'Setup Crew',
    isQualified: true,
    createdAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 11,
    workRoleId: 3,
    workRoleName: 'Kitchen Helper',
    isQualified: false,
    createdAt: '2025-01-02T00:00:00.000Z',
  },
];

const mockMyCerts = [
  {
    id: 20,
    certificationId: 1,
    certificationName: 'First Aid',
    certificationDate: '2025-06-01',
    validUntil: '2028-06-01',
    createdAt: '2025-06-01T00:00:00.000Z',
  },
];

const mockWorkload = {
  items: [
    {
      userId: 'user-1',
      name: 'Alice Anderson',
      assignmentCount: 2,
      hours: 12,
      criticalAssignmentCount: 1,
      hasAbsence: false,
      weeks: Array.from({ length: 12 }, (_, i) => ({
        start: new Date(Date.now() + i * 7 * DAY_MS).toISOString(),
        count: i === 0 ? 2 : 0,
        hours: i === 0 ? 12 : 0,
      })),
    },
    {
      userId: 'user-2',
      name: 'Bob Brown',
      assignmentCount: 1,
      hours: 8,
      criticalAssignmentCount: 0,
      hasAbsence: false,
      weeks: Array.from({ length: 12 }, (_, i) => ({
        start: new Date(Date.now() + i * 7 * DAY_MS).toISOString(),
        count: i === 1 ? 1 : 0,
        hours: i === 1 ? 8 : 0,
      })),
    },
    {
      userId: 'user-3',
      name: 'Charlie Clark',
      assignmentCount: 0,
      hours: 0,
      criticalAssignmentCount: 0,
      hasAbsence: true,
      weeks: Array.from({ length: 12 }, (_, i) => ({
        start: new Date(Date.now() + i * 7 * DAY_MS).toISOString(),
        count: 0,
        hours: 0,
      })),
    },
  ],
};

const mockAbsences = [
  {
    id: 1,
    userId: testUser.id,
    type: 'away',
    description: 'Summer vacation',
    startDate: new Date(Date.now() + 14 * DAY_MS).toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 20 * DAY_MS).toISOString().slice(0, 10),
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
  {
    id: 2,
    userId: testUser.id,
    type: 'sick',
    description: 'Flu',
    startDate: new Date(Date.now() - 5 * DAY_MS).toISOString().slice(0, 10),
    endDate: new Date(Date.now() - 3 * DAY_MS).toISOString().slice(0, 10),
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
];

// ---------------------------------------------------------------------------
// Mock setup
// ---------------------------------------------------------------------------

async function setupAllApis(page: import('@playwright/test').Page) {
  await mockCommonApis(page, testUser, [testOrg]);
  await mockNotifications(page, mockNotificationsData, 2);
  await mockOccurrences(page, mockOccurrencesData);
  await mockOrgApis(page, ORG_ID, {
    sites: mockSites,
    rooms: mockRooms,
    teams: mockTeams,
    workRoles: mockWorkRoles,
    certifications: mockCertifications,
    orgUsers: mockOrgUsers,
  });
  await mockUsersList(page, mockContacts);
  await mockUserList(
    page,
    mockContacts.map(u => ({ id: u.id, name: u.name })),
  );
  await mockEventSeriesManagement(page, mockEventSeries);
  await mockMyWorkRolesAndCerts(page, ORG_ID, {
    workRoles: mockMyWorkRoles,
    certifications: mockMyCerts,
  });
  await mockAuthAccounts(page, [
    { provider: 'discord', providerAccountId: '123', createdAt: '2025-01-01T00:00:00.000Z' },
    { provider: 'google', providerAccountId: '456', createdAt: '2025-02-01T00:00:00.000Z' },
  ]);
  await page.route(
    url =>
      url.pathname === '/api/v1/calendars' && url.searchParams.get('organizationId') === ORG_ID,
    route => route.fulfill({ json: mockCalendars }),
  );
  await page.route(
    url =>
      url.pathname.includes('/api/v1/organizations/') &&
      url.pathname.endsWith('/staffing/workload'),
    route => route.fulfill({ json: mockWorkload }),
  );
  await page.route('**/api/v1/users/@me/absences?*', route =>
    route.fulfill({ json: mockAbsences }),
  );
  await page.route('**/api/v1/users/@me/absences', route => route.fulfill({ json: mockAbsences }));
  // The calendar, management and staffing pages fetch teams with only a
  // `limit` query param (no `page`), which the mockOrgApis predicate does not
  // match. Later route registrations win, so this catches those calls.
  await page.route(
    url => url.pathname === `/api/v1/organizations/${ORG_ID}/teams`,
    route =>
      route.fulfill({ json: { items: mockTeams, total: mockTeams.length, page: 0, limit: 200 } }),
  );
  // The Profile page shows the user's event assignments.
  await page.route(
    url =>
      url.pathname === `/api/v1/organizations/${ORG_ID}/users/${testUser.id}/event-assignments`,
    route => route.fulfill({ json: { items: [], total: 0, page: 0, limit: 10 } }),
  );
}

async function screenshot(page: import('@playwright/test').Page, name: string) {
  // Guard against "data could not be loaded" warnings leaking into the
  // promotional screenshots.
  await expect(page.getByText(/could not be loaded/i)).toHaveCount(0);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/${name}.png`,
    fullPage: true,
  });
}

// ---------------------------------------------------------------------------
// Screenshot tests
// ---------------------------------------------------------------------------

test.describe('Promotional screenshots', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('home', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
    await expect(page.getByText('Upcoming events')).toBeVisible();
    await screenshot(page, 'home');
  });

  test('calendar', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/events/calendar');
    await waitForAppReady(page);
    await expect(page.locator('.rbc-calendar')).toBeVisible();
    // Wait for events to render on the calendar.
    await expect(page.locator('.rbc-event').first()).toBeVisible();
    await screenshot(page, 'calendar');
  });

  test('event management', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/events/management');
    await waitForAppReady(page);
    await expect(page.getByText('Summer Festival')).toBeVisible();
    await screenshot(page, 'event-management');
  });

  test('staffing', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/events/staffing');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Staffing' })).toBeVisible();
    await expect(page.getByText('Summer Festival')).toBeVisible();
    await screenshot(page, 'staffing');
  });

  test('teams', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/teams');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Teams' })).toBeVisible();
    await expect(page.getByText('Setup Team')).toBeVisible();
    await screenshot(page, 'teams');
  });

  test('organization general', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/organization/general');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: testOrg.name })).toBeVisible();
    await screenshot(page, 'organization-general');
  });

  test('sites', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/organization/sites');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Sites' })).toBeVisible();
    await expect(page.getByText('Main Hall')).toBeVisible();
    await screenshot(page, 'sites');
  });

  test('work roles', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/organization/work-roles');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Work roles' })).toBeVisible();
    await expect(page.getByText('Setup Crew')).toBeVisible();
    await screenshot(page, 'work-roles');
  });

  test('org users', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/organization/users');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
    await expect(page.getByText('Alice Anderson')).toBeVisible();
    await screenshot(page, 'org-users');
  });

  test('contacts', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/users');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Contacts' })).toBeVisible();
    await expect(page.getByText('Bob Brown')).toBeVisible();
    await screenshot(page, 'contacts');
  });

  test('profile', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/profile');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
    await expect(page.getByText('My work roles')).toBeVisible();
    await screenshot(page, 'profile');
  });

  test('account', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/account');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Personal information' })).toBeVisible();
    await screenshot(page, 'account');
  });

  test('absences', async ({ page }) => {
    await setupAllApis(page);
    await gotoApp(page, '/absences');
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { name: 'Absences', exact: true })).toBeVisible();
    await expect(page.getByText('Summer vacation', { exact: true })).toBeVisible();
    await screenshot(page, 'absences');
  });
});
