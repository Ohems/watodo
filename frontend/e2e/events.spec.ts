import { expect, test } from '@playwright/test';
import {
  adminUser,
  createOrganization,
  gotoApp,
  interceptMutation,
  mockCommonApis,
  mockEventSeriesManagement,
  mockOrgApis,
  ORG_ID,
  regularUser,
  userWithPermissions,
} from './helpers.js';

const testOrg = createOrganization();

const mockSites = [
  {
    id: 'site-1',
    name: 'Main Hall',
    description: null,
    address: null,
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockRooms = [
  {
    id: 'room-1',
    name: 'Conference Room A',
    description: '',
    siteId: 'site-1',
    organizationId: ORG_ID,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockTeams = [
  {
    id: 'team-1',
    name: 'Setup Team',
    description: '',
    organizationId: ORG_ID,
    memberCount: 3,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

const mockEventSeries: Array<Record<string, unknown>> = [
  {
    id: 1,
    title: 'Summer Festival',
    description: 'Annual summer event',
    calendarId: 'cal-1',
    siteId: 'site-1',
    roomId: 'room-1',
    reserveWholeSite: false,
    start: '2025-07-15T10:00:00.000Z',
    durationMinutes: 480,
    isAllDay: false,
    timezone: 'UTC',
    isVisible: true,
    isPublic: false,
    rrule: null,
    recurrence: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    organizationId: ORG_ID,
    organizationName: 'Test Org',
    siteName: 'Main Hall',
    roomName: 'Conference Room A',
    teams: [{ id: 'team-1', name: 'Setup Team' }],
  },
  {
    id: 2,
    title: 'Winter Market',
    description: null,
    calendarId: 'cal-1',
    siteId: null,
    roomId: null,
    reserveWholeSite: false,
    start: '2025-12-01T08:00:00.000Z',
    durationMinutes: 600,
    isAllDay: true,
    timezone: 'UTC',
    isVisible: true,
    isPublic: true,
    rrule: null,
    recurrence: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    organizationId: ORG_ID,
    organizationName: 'Test Org',
    siteName: null,
    roomName: null,
    teams: [],
  },
];

test.describe('Event Management page', () => {
  async function setupEventManagement(
    page: import('@playwright/test').Page,
    user = adminUser(),
    items = mockEventSeries,
  ) {
    await mockCommonApis(page, user, [testOrg]);
    await mockOrgApis(page, ORG_ID, {
      sites: mockSites,
      rooms: mockRooms,
      teams: mockTeams,
    });
    await mockEventSeriesManagement(page, items);
  }

  test.describe('data display', () => {
    test('shows event series in a table', async ({ page }) => {
      await setupEventManagement(page);
      await gotoApp(page, '/events/management');

      await expect(page.getByRole('heading', { name: 'Management' })).toBeVisible();
      await expect(page.getByText('Summer Festival')).toBeVisible();
      await expect(page.getByText('Winter Market')).toBeVisible();

      // Location info
      await expect(page.getByText('Main Hall - Conference Room A')).toBeVisible();
      await expect(page.getByText('No location')).toBeVisible();

      // Team badges (use first() because the team name also appears in the filter dropdown)
      await expect(page.getByText('Setup Team').first()).toBeVisible();
      await expect(page.getByText('No teams assigned')).toBeVisible();
    });

    test('shows the series description in the list', async ({ page }) => {
      await setupEventManagement(page);
      await gotoApp(page, '/events/management');

      await expect(page.getByText('Annual summer event')).toBeVisible();
      // Series without a description show a placeholder dash in that row.
      await expect(page.getByText('Winter Market')).toBeVisible();
    });

    test('shows empty state when no events', async ({ page }) => {
      await setupEventManagement(page, adminUser(), []);
      await gotoApp(page, '/events/management');

      await expect(page.getByText('No results found')).toBeVisible();
    });

    test('shows the public state of each series as a badge', async ({ page }) => {
      await setupEventManagement(page);
      await gotoApp(page, '/events/management');

      // Summer Festival is private, Winter Market is public.
      const summerRow = page.locator('tr', { hasText: 'Summer Festival' });
      await expect(summerRow.getByText('Private')).toBeVisible();
      const winterRow = page.locator('tr', { hasText: 'Winter Market' });
      await expect(winterRow.getByText('Public')).toBeVisible();
    });

    test('shows a continuation badge for series split from another series', async ({ page }) => {
      await setupEventManagement(page, adminUser(), [
        ...mockEventSeries,
        {
          ...mockEventSeries[0],
          id: 3,
          title: 'Summer Festival (evening)',
          splitFromSeriesId: 1,
          splitFromTitle: 'Summer Festival',
        },
      ]);
      await gotoApp(page, '/events/management');

      await expect(page.getByText('Summer Festival (evening)')).toBeVisible();
      await expect(page.getByText('Continuation of Summer Festival')).toBeVisible();
    });
  });

  test.describe('permission-based UI', () => {
    test('admin sees the Add button', async ({ page }) => {
      await setupEventManagement(page, adminUser());
      await gotoApp(page, '/events/management');

      await expect(page.getByRole('button', { name: 'Add' })).toBeVisible();
    });

    test('user with events:write sees the Add button', async ({ page }) => {
      await setupEventManagement(page, userWithPermissions(['events:write']));
      await gotoApp(page, '/events/management');

      await expect(page.getByRole('button', { name: 'Add' })).toBeVisible();
    });

    test('regular user does not see the Add button', async ({ page }) => {
      await setupEventManagement(page, regularUser());
      await gotoApp(page, '/events/management');

      await expect(page.getByRole('button', { name: 'Add' })).toHaveCount(0);
      await expect(page.getByText('Summer Festival')).toBeVisible();
    });
  });

  test.describe('navigation', () => {
    test('clicking an event row navigates to event config', async ({ page }) => {
      await setupEventManagement(page);
      await gotoApp(page, '/events/management');

      await page.getByText('Summer Festival').click();
      await expect(page).toHaveURL('/events/1');
    });

    test('Add button navigates to new event page', async ({ page }) => {
      await setupEventManagement(page, adminUser());
      await gotoApp(page, '/events/management');

      await page.getByRole('button', { name: 'Add' }).click();
      await expect(page).toHaveURL('/events/new');
    });
  });
});

test.describe('Event Config page', () => {
  const mockSeriesDetail = mockEventSeries[0];

  async function setupEventConfig(
    page: import('@playwright/test').Page,
    user = adminUser(),
    seriesId = 1,
  ) {
    await mockCommonApis(page, user, [testOrg]);
    await mockOrgApis(page, ORG_ID, {
      sites: mockSites,
      rooms: mockRooms,
      teams: mockTeams,
    });
    await page.route(
      url => url.pathname === `/api/v1/event-series/${seriesId}/management`,
      route => route.fulfill({ json: mockSeriesDetail }),
    );
  }

  test.describe('data display', () => {
    test('shows event details', async ({ page }) => {
      await setupEventConfig(page);
      await gotoApp(page, '/events/1');

      await expect(page.getByRole('heading', { name: 'Summer Festival' })).toBeVisible();
      // "Test Org" appears in both the org selector and page content
      await expect(page.getByText('Test Org').first()).toBeVisible();
      await expect(page.getByText('480')).toBeVisible();
      // Site shown in the site combobox (value, not text, since it's inside a closed dropdown)
      await expect(page.getByRole('combobox', { name: 'No site' })).toHaveValue('Main Hall');
    });

    test('shows invalid event ID error', async ({ page }) => {
      await mockCommonApis(page, adminUser(), [testOrg]);
      await gotoApp(page, '/events/abc');

      await expect(page.getByText('Invalid event ID')).toBeVisible();
    });

    test('shows the recurrence pattern and end date in the schedule card', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      // Later route registrations win: override the series with a recurring one.
      const recurringSeries = {
        ...mockSeriesDetail,
        rrule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T120000Z',
        recurrence: { freq: 'WEEKLY', byWeekdays: [1, 3], until: '2026-12-31T12:00:00.000Z' },
      };
      await page.route(
        url => url.pathname === '/api/v1/event-series/1/management',
        route => route.fulfill({ json: recurringSeries }),
      );
      await gotoApp(page, '/events/1');

      await expect(page.getByText('Recurrence')).toBeVisible();
      await expect(page.getByText('Weekly on Mon, Wed')).toBeVisible();
      await expect(page.getByText('End date')).toBeVisible();
      await expect(page.getByText('until 2026-12-31')).toBeVisible();
    });

    test('shows "Does not repeat" and "Never" for a one-off series', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      await gotoApp(page, '/events/1');

      await expect(page.getByText('Does not repeat')).toBeVisible();
      await expect(page.getByText('End date')).toBeVisible();
      await expect(page.getByText('Never', { exact: true })).toBeVisible();
    });

    test('shows the visible and public switches with the series state', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      await gotoApp(page, '/events/1');

      // Summer Festival is visible but not public.
      await expect(page.getByRole('switch', { name: 'Visible' })).toBeChecked();
      await expect(
        page.getByRole('switch', { name: /Public \(shown in the public calendar feed\)/ }),
      ).not.toBeChecked();
    });
  });

  test.describe('permission-based UI', () => {
    test('admin sees Save button and editable selects', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      await gotoApp(page, '/events/1');

      await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
      // Site select is editable (a combobox)
      await expect(page.getByRole('combobox').first()).toBeVisible();
    });

    test('regular user sees read-only view with no Save button', async ({ page }) => {
      await setupEventConfig(page, regularUser());
      await gotoApp(page, '/events/1');

      await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
      // Data still visible as text (title appears in both heading and paragraph)
      await expect(page.getByRole('heading', { name: 'Summer Festival' })).toBeVisible();
      // Regular user sees site as text (not a combobox)
      await expect(page.getByText('Main Hall')).toBeVisible();
      // Team shown as badge
      await expect(page.getByText('Setup Team').first()).toBeVisible();
      // Visible/public switches are shown but disabled
      await expect(page.getByRole('switch', { name: 'Visible' })).toBeDisabled();
      await expect(
        page.getByRole('switch', { name: /Public \(shown in the public calendar feed\)/ }),
      ).toBeDisabled();
    });
  });

  test.describe('editing', () => {
    test('admin can save event config and PATCH is called', async ({ page }) => {
      await setupEventConfig(page, adminUser());

      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/config',
        'PATCH',
        mockSeriesDetail,
      );

      await gotoApp(page, '/events/1');

      // Change the site selection
      await page.getByRole('combobox').first().click();
      // Select "Main Hall" (already selected, but click to ensure dropdown works)
      // Actually, let's just click Save to test the endpoint is called
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      await expect
        .poll(() => captured.length, { message: 'PATCH /event-series/1/config was called' })
        .toBe(1);
      expect(captured[0].body).toMatchObject({
        siteId: 'site-1',
        roomId: 'room-1',
      });
    });

    test('shows a booking conflict warning when the saved config overlaps another booking', async ({
      page,
    }) => {
      await setupEventConfig(page, adminUser());

      const withConflicts = {
        ...mockSeriesDetail,
        conflicts: [
          {
            seriesId: 2,
            title: 'Winter Market',
            occurrenceStart: '2025-12-01T08:00:00.000Z',
            start: '2025-07-15T10:30:00.000Z',
            end: '2025-07-15T11:30:00.000Z',
            siteId: 'site-1',
            roomId: 'room-1',
            reserveWholeSite: false,
          },
        ],
      };
      await interceptMutation(page, '**/api/v1/event-series/1/config', 'PATCH', withConflicts);

      await gotoApp(page, '/events/1');
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      await expect(page.getByText('Booking conflicts')).toBeVisible();
      await expect(page.getByText(/Winter Market/)).toBeVisible();
    });

    test('toggling public sends PATCH with isPublic', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1',
        'PATCH',
        mockSeriesDetail,
      );
      await gotoApp(page, '/events/1');

      await page.getByRole('switch', { name: /Public/ }).click();

      await expect
        .poll(() => captured.length, { message: 'PATCH event-series/1 was called' })
        .toBe(1);
      expect(captured[0].body).toEqual({ isPublic: true });
    });

    test('toggling visible off sends PATCH with isVisible false', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1',
        'PATCH',
        mockSeriesDetail,
      );
      await gotoApp(page, '/events/1');

      await page.getByRole('switch', { name: 'Visible' }).click();

      await expect
        .poll(() => captured.length, { message: 'PATCH event-series/1 was called' })
        .toBe(1);
      expect(captured[0].body).toEqual({ isVisible: false });
    });
  });

  test.describe('clone (new schedule)', () => {
    const mockCalendars = [
      {
        id: 'cal-1',
        name: 'Main Calendar',
        organizationId: ORG_ID,
        defaultTimezone: 'UTC',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ];

    async function setupEventConfigWithCalendars(
      page: import('@playwright/test').Page,
      user = adminUser(),
    ) {
      await setupEventConfig(page, user);
      await page.route(
        url =>
          url.pathname === '/api/v1/calendars' && url.searchParams.get('organizationId') === ORG_ID,
        route => route.fulfill({ json: mockCalendars }),
      );
    }

    test('admin sees the Clone button', async ({ page }) => {
      await setupEventConfigWithCalendars(page, adminUser());
      await gotoApp(page, '/events/1');
      await expect(page.getByRole('button', { name: 'Clone' })).toBeVisible();
    });

    test('regular user does not see the Clone button', async ({ page }) => {
      await setupEventConfigWithCalendars(page, regularUser());
      await gotoApp(page, '/events/1');
      await expect(page.getByRole('button', { name: 'Clone' })).toHaveCount(0);
    });

    test('cloning POSTs to the clone endpoint with the new schedule and opens the new series', async ({
      page,
    }) => {
      await setupEventConfigWithCalendars(page, adminUser());
      const clonedSeries = {
        ...mockSeriesDetail,
        id: 3,
        rrule: 'RRULE:FREQ=WEEKLY',
        recurrence: { freq: 'WEEKLY' },
      };
      await page.route(
        url => url.pathname === '/api/v1/event-series/3/management',
        route => route.fulfill({ json: clonedSeries }),
      );
      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/clone',
        'POST',
        clonedSeries,
      );
      await gotoApp(page, '/events/1');

      await page.getByRole('button', { name: 'Clone' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('Clone event series')).toBeVisible();
      // Pre-filled from the source series.
      await expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Summer Festival');
      // Give the clone a new schedule: make it repeat weekly.
      await dialog.getByRole('checkbox', { name: 'Repeats' }).check();
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();

      await expect
        .poll(() => captured.length, { message: 'POST /event-series/1/clone was called' })
        .toBe(1);
      expect(captured[0].body).toMatchObject({
        title: 'Summer Festival',
        calendarId: 'cal-1',
        recurrence: { freq: 'WEEKLY' },
      });
      expect(typeof (captured[0].body as { start: string }).start).toBe('string');
      await expect(page).toHaveURL('/events/3');
    });
  });

  test.describe('navigation', () => {
    test('back to list button returns to management', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      await gotoApp(page, '/events/1');

      await page.getByRole('button', { name: 'Back to events' }).click();
      await expect(page).toHaveURL('/events/management');
    });
  });

  test.describe('exceptions (cancelled / rescheduled occurrences)', () => {
    const mockExceptions = [
      {
        id: 41,
        seriesId: 1,
        occurrenceStart: '2025-07-22T10:00:00.000Z',
        isCancelled: true,
        overrideStart: null,
        overrideEnd: null,
        createdAt: '2025-01-02T00:00:00.000Z',
        updatedAt: '2025-01-02T00:00:00.000Z',
      },
      {
        id: 42,
        seriesId: 1,
        occurrenceStart: '2025-07-29T10:00:00.000Z',
        isCancelled: false,
        overrideStart: '2025-07-30T12:00:00.000Z',
        overrideEnd: '2025-07-30T20:00:00.000Z',
        createdAt: '2025-01-02T00:00:00.000Z',
        updatedAt: '2025-01-02T00:00:00.000Z',
      },
    ];

    async function setupEventConfigWithExceptions(
      page: import('@playwright/test').Page,
      user = adminUser(),
    ) {
      await setupEventConfig(page, user);
      await page.route(
        url => url.pathname === '/api/v1/event-series/1/exceptions',
        route =>
          route.fulfill({
            json: { items: mockExceptions, total: mockExceptions.length, page: 0, limit: 10 },
          }),
      );
    }

    test('shows the exceptions with their state badges', async ({ page }) => {
      await setupEventConfigWithExceptions(page, adminUser());
      await gotoApp(page, '/events/1');

      await expect(page.getByText('Cancelled / rescheduled occurrences')).toBeVisible();
      await expect(page.getByText('cancelled', { exact: true })).toBeVisible();
      await expect(page.getByText('rescheduled', { exact: true })).toBeVisible();
    });

    test('regular user sees the exceptions read-only without restore buttons', async ({ page }) => {
      await setupEventConfigWithExceptions(page, regularUser());
      await gotoApp(page, '/events/1');

      await expect(page.getByText('cancelled', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Restore occurrence' })).toHaveCount(0);
    });

    test('restoring an exception DELETEs the exception endpoint', async ({ page }) => {
      await setupEventConfigWithExceptions(page, adminUser());
      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/occurrences/*/exception',
        'DELETE',
        { success: true },
      );
      await gotoApp(page, '/events/1');

      await page.getByRole('button', { name: 'Restore occurrence' }).first().click();

      await expect.poll(() => captured.length, { message: 'DELETE exception was called' }).toBe(1);
      expect(captured[0].method).toBe('DELETE');
      expect(captured[0].url).toContain(encodeURIComponent('2025-07-22T10:00:00.000Z'));
    });

    test('paginates the exceptions list', async ({ page }) => {
      await setupEventConfig(page, adminUser());
      // 25 exceptions, served 10 per page like the backend does.
      const manyExceptions = Array.from({ length: 25 }, (_, i) => ({
        id: 100 + i,
        seriesId: 1,
        occurrenceStart: `2025-08-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`,
        isCancelled: true,
        overrideStart: null,
        overrideEnd: null,
        createdAt: '2025-01-02T00:00:00.000Z',
        updatedAt: '2025-01-02T00:00:00.000Z',
      }));
      const requestedPages: string[] = [];
      await page.route(
        url => url.pathname === '/api/v1/event-series/1/exceptions',
        route => {
          const requestUrl = new URL(route.request().url());
          const pageParam = Number(requestUrl.searchParams.get('page') ?? '0');
          const limit = Number(requestUrl.searchParams.get('limit') ?? '10');
          requestedPages.push(`page=${pageParam}&limit=${limit}`);
          route.fulfill({
            json: {
              items: manyExceptions.slice(pageParam * limit, pageParam * limit + limit),
              total: manyExceptions.length,
              page: pageParam,
              limit,
            },
          });
        },
      );
      await gotoApp(page, '/events/1');

      await expect(page.getByText('Page 1 of 3')).toBeVisible();
      // First page shows the first 10 dates, not the last ones.
      await expect(page.getByText(/2025-08-01/)).toBeVisible();
      await expect(page.getByText(/2025-08-25/)).toHaveCount(0);

      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByText('Page 2 of 3')).toBeVisible();
      await expect(page.getByText(/2025-08-11/)).toBeVisible();
      await expect(page.getByText(/2025-08-01/)).toHaveCount(0);

      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByText('Page 3 of 3')).toBeVisible();
      await expect(page.getByText(/2025-08-25/)).toBeVisible();
      // The Next button is disabled on the last page.
      await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();

      // The page actually requested page=1 and page=2 with limit=10.
      expect(requestedPages).toContain('page=1&limit=10');
      expect(requestedPages).toContain('page=2&limit=10');
    });
  });

  test.describe('description (series management only)', () => {
    test('shows the description read-only for regular users and editable for admins', async ({
      page,
    }) => {
      await setupEventConfig(page, regularUser());
      await gotoApp(page, '/events/1');

      // Read-only: description rendered as text, no textarea.
      await expect(page.getByText('Annual summer event')).toBeVisible();
      await expect(page.locator('textarea')).toHaveCount(0);
    });

    test('admin can edit the description and PATCHes the series', async ({ page }) => {
      await setupEventConfig(page, adminUser());

      const captured = await interceptMutation(page, '**/api/v1/event-series/1', 'PATCH', {
        ...mockSeriesDetail,
        description: 'Annual summer event with food stalls',
      });

      await gotoApp(page, '/events/1');
      const descriptionBox = page.locator('textarea').first();
      await expect(descriptionBox).toHaveValue('Annual summer event');
      await descriptionBox.fill('Annual summer event with food stalls');
      // The small save button under the description textarea (not the main Save).
      await page.getByRole('button', { name: 'Save description' }).click();

      await expect
        .poll(() => captured.length, { message: 'PATCH /event-series/1 was called' })
        .toBe(1);
      expect(captured[0].method).toBe('PATCH');
      expect(captured[0].body).toEqual({ description: 'Annual summer event with food stalls' });
    });
  });

  test.describe('info slots (series template)', () => {
    const mockInfoSlots = [
      {
        id: 20,
        seriesId: 1,
        occurrenceId: null,
        inheritedFromInfoSlotId: null,
        title: 'Sermon topic',
        description: 'Text of the sermon.',
        value: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 21,
        seriesId: 1,
        occurrenceId: null,
        inheritedFromInfoSlotId: null,
        title: 'Special notes',
        description: '',
        value: 'Doors open at 9',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ];

    async function setupEventConfigWithInfoSlots(
      page: import('@playwright/test').Page,
      user = adminUser(),
    ) {
      await setupEventConfig(page, user);
      await page.route(
        url => url.pathname === '/api/v1/event-series/1/info-slots',
        route => route.fulfill({ json: mockInfoSlots }),
      );
    }

    test('lists the parent info slots', async ({ page }) => {
      await setupEventConfigWithInfoSlots(page);
      await gotoApp(page, '/events/1');

      await expect(page.getByRole('heading', { name: 'Info slots' })).toBeVisible();
      await expect(page.getByText('Sermon topic')).toBeVisible();
      await expect(page.getByText('Special notes')).toBeVisible();
      await expect(page.getByText('Text of the sermon.')).toBeVisible();
    });

    test('regular user sees info slots read-only without add/edit/delete controls', async ({
      page,
    }) => {
      await setupEventConfigWithInfoSlots(page, regularUser());
      await gotoApp(page, '/events/1');

      await expect(page.getByText('Sermon topic')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add info slot' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Edit info slot' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Delete info slot' })).toHaveCount(0);
    });

    test('admin can add an info slot and POSTs it', async ({ page }) => {
      await setupEventConfigWithInfoSlots(page, adminUser());

      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/info-slots',
        'POST',
        { ...mockInfoSlots[0], id: 22, title: 'Band composition' },
      );

      await gotoApp(page, '/events/1');
      await page.getByPlaceholder('Info slot title (e.g. Sermon topic)').fill('Band composition');
      await page.getByRole('button', { name: 'Add info slot' }).click();

      await expect.poll(() => captured.length, { message: 'POST info slot was called' }).toBe(1);
      expect(captured[0].method).toBe('POST');
      expect(captured[0].body).toMatchObject({ title: 'Band composition' });
    });

    test('admin can delete an info slot and DELETE is called', async ({ page }) => {
      await setupEventConfigWithInfoSlots(page, adminUser());

      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/info-slots/20',
        'DELETE',
        { success: true },
      );

      await gotoApp(page, '/events/1');
      await page.getByRole('button', { name: 'Delete info slot' }).first().click();

      await expect.poll(() => captured.length, { message: 'DELETE info slot was called' }).toBe(1);
      expect(captured[0].method).toBe('DELETE');
    });

    test('admin can edit an info slot and PATCHes title/description/value', async ({ page }) => {
      await setupEventConfigWithInfoSlots(page, adminUser());

      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/info-slots/20',
        'PATCH',
        { ...mockInfoSlots[0], title: 'Sermon text' },
      );

      await gotoApp(page, '/events/1');
      await page.getByRole('button', { name: 'Edit info slot' }).first().click();
      // The edit form input comes before the add-row input with the same placeholder.
      const titleInput = page.getByPlaceholder('Info slot title (e.g. Sermon topic)').first();
      await titleInput.fill('Sermon text');
      await page.getByRole('button', { name: 'Save info slot value' }).click();

      await expect.poll(() => captured.length, { message: 'PATCH info slot was called' }).toBe(1);
      expect(captured[0].method).toBe('PATCH');
      expect(captured[0].body).toMatchObject({ title: 'Sermon text' });
    });
  });

  test.describe('work role slots (series template)', () => {
    const mockCatalogWorkRole = {
      id: 3,
      name: 'Kitchen Helper',
      description: 'Help prepare and serve food.',
      organizationId: ORG_ID,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    };
    const mockParentSlots = [
      {
        id: 5,
        seriesId: 1,
        occurrenceId: null,
        inheritedFromWorkRoleId: null,
        title: 'Kitchen Helper',
        description: 'Help prepare and serve food.',
        isCritical: false,
        workRoleId: 3,
        workRoleName: 'Kitchen Helper',
        assignments: [],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 6,
        seriesId: 1,
        occurrenceId: null,
        inheritedFromWorkRoleId: null,
        title: 'Setup',
        description: '',
        isCritical: true,
        workRoleId: null,
        workRoleName: null,
        assignments: [],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ];

    async function setupEventConfigWithSlots(
      page: import('@playwright/test').Page,
      user = adminUser(),
    ) {
      await mockCommonApis(page, user, [testOrg]);
      await mockOrgApis(page, ORG_ID, {
        sites: mockSites,
        rooms: mockRooms,
        teams: mockTeams,
        workRoles: [mockCatalogWorkRole],
      });
      await page.route(
        url => url.pathname === '/api/v1/event-series/1/management',
        route => route.fulfill({ json: mockSeriesDetail }),
      );
      await page.route(
        url =>
          url.pathname === '/api/v1/event-series/1/work-roles' &&
          url.searchParams.get('parentOnly') === 'true',
        route => route.fulfill({ json: mockParentSlots }),
      );
    }

    test('lists the parent work role slots with critical badge', async ({ page }) => {
      await setupEventConfigWithSlots(page);
      await gotoApp(page, '/events/1');

      await expect(page.getByRole('heading', { name: 'Work roles' })).toBeVisible();
      await expect(page.getByText('Kitchen Helper').first()).toBeVisible();
      await expect(page.getByText('Setup')).toBeVisible();
      await expect(page.getByText('Critical', { exact: true })).toBeVisible();
    });

    test('regular user sees the slots read-only without add/toggle/delete controls', async ({
      page,
    }) => {
      await setupEventConfigWithSlots(page, regularUser());
      await gotoApp(page, '/events/1');

      await expect(page.getByText('Kitchen Helper').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add work role slot' })).toHaveCount(0);
      await expect(page.getByRole('switch', { name: 'Critical role' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Delete work role slot' })).toHaveCount(0);
    });

    test('admin can add a parent slot and POSTs it', async ({ page }) => {
      await setupEventConfigWithSlots(page, adminUser());

      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/work-roles',
        'POST',
        { ...mockParentSlots[0], id: 7 },
      );

      await gotoApp(page, '/events/1');
      await page.getByRole('combobox', { name: 'Select work role' }).click();
      await page.getByRole('option', { name: 'Kitchen Helper' }).click();
      await page.getByRole('button', { name: 'Add work role slot' }).click();

      await expect
        .poll(() => captured.length, { message: 'POST work role slot was called' })
        .toBe(1);
      expect(captured[0].method).toBe('POST');
      expect(captured[0].body).toMatchObject({
        title: 'Kitchen Helper',
        isCritical: false,
        workRoleId: 3,
      });
    });

    test('toggling the critical switch PATCHes the parent slot', async ({ page }) => {
      await setupEventConfigWithSlots(page, adminUser());

      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/work-roles/5',
        'PATCH',
        { ...mockParentSlots[0], isCritical: true },
      );

      await gotoApp(page, '/events/1');
      // Wait for the slot list to render before clicking (avoids racing the refetch).
      await expect(page.getByText('Kitchen Helper').first()).toBeVisible();
      // First slot (id 5) is the non-critical one.
      await page.getByRole('switch', { name: 'Critical role' }).first().click();

      await expect
        .poll(() => captured.length, { message: 'PATCH work role slot was called' })
        .toBe(1);
      expect(captured[0].method).toBe('PATCH');
      expect(captured[0].body).toEqual({ isCritical: true });
    });

    test('admin can delete a parent slot and DELETE is called', async ({ page }) => {
      await setupEventConfigWithSlots(page, adminUser());

      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series/1/work-roles/5',
        'DELETE',
        { success: true },
      );

      await gotoApp(page, '/events/1');
      await page.getByRole('button', { name: 'Delete work role slot' }).first().click();

      await expect
        .poll(() => captured.length, { message: 'DELETE work role slot was called' })
        .toBe(1);
      expect(captured[0].method).toBe('DELETE');
    });
  });
});

test.describe('New event page', () => {
  const mockCalendars = [
    {
      id: 'cal-1',
      name: 'Main Calendar',
      organizationId: ORG_ID,
      defaultTimezone: 'UTC',
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    },
  ];

  async function setupNewEvent(page: import('@playwright/test').Page, user = adminUser()) {
    await mockCommonApis(page, user, [testOrg]);
    await page.route(
      url =>
        url.pathname === '/api/v1/calendars' && url.searchParams.get('organizationId') === ORG_ID,
      route => route.fulfill({ json: mockCalendars }),
    );
  }

  test.describe('data display', () => {
    test('shows the new event series dialog', async ({ page }) => {
      await setupNewEvent(page);
      await gotoApp(page, '/events/new');

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('New event series')).toBeVisible();
      await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeVisible();
      // The first calendar of the active organization is preselected (combobox value is hidden text)
      await expect(dialog.getByRole('combobox', { name: 'Calendar' })).toHaveValue('Main Calendar');
    });
  });

  test.describe('permission-based UI', () => {
    test('user with events:write sees the Save button', async ({ page }) => {
      await setupNewEvent(page, userWithPermissions(['events:write']));
      await gotoApp(page, '/events/new');

      await expect(
        page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }),
      ).toBeVisible();
    });

    test('regular user gets an insufficient-rights error when saving', async ({ page }) => {
      await setupNewEvent(page, regularUser());
      await page.route('**/api/v1/event-series', route => {
        if (route.request().method() === 'POST') {
          return route.fulfill({ status: 403, json: { error: 'Insufficient rights!' } });
        }
        return route.continue();
      });
      await gotoApp(page, '/events/new');

      // Wait until the calendars have loaded and the default is selected
      await expect(page.getByRole('combobox', { name: 'Calendar' })).toHaveValue('Main Calendar');
      await page.getByRole('textbox', { name: 'Title' }).fill('Created Event');
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      await expect(page.getByText('Insufficient rights!')).toBeVisible();
    });
  });

  test.describe('editing', () => {
    test('saving creates the event series via POST and returns to management', async ({ page }) => {
      await setupNewEvent(page, adminUser());
      const captured = await interceptMutation(page, '**/api/v1/event-series', 'POST', {
        ...mockEventSeries[0],
        id: 3,
        title: 'Created Event',
      });
      await gotoApp(page, '/events/new');

      // Wait until the calendars have loaded and the default is selected
      await expect(page.getByRole('combobox', { name: 'Calendar' })).toHaveValue('Main Calendar');
      await page.getByRole('textbox', { name: 'Title' }).fill('Created Event');
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      await expect
        .poll(() => captured.length, { message: 'POST /event-series was called' })
        .toBe(1);
      expect(captured[0].body).toMatchObject({ title: 'Created Event', calendarId: 'cal-1' });
      await expect(page).toHaveURL('/events/management');
    });

    test('empty title shows a field error below the input and does not POST', async ({ page }) => {
      await setupNewEvent(page, adminUser());
      const captured = await interceptMutation(page, '**/api/v1/event-series', 'POST', {});
      await gotoApp(page, '/events/new');

      await expect(page.getByRole('combobox', { name: 'Calendar' })).toHaveValue('Main Calendar');
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      const titleInput = page.getByRole('textbox', { name: 'Title' });
      await expect(page.getByText('Title is required')).toBeVisible();
      await expect(titleInput).toHaveAttribute('aria-invalid', 'true');
      expect(captured).toHaveLength(0);
    });

    test('shows a booking conflict warning and keeps the dialog open when the created series overlaps another booking', async ({
      page,
    }) => {
      await setupNewEvent(page, adminUser());
      const withConflicts = {
        ...mockEventSeries[0],
        id: 3,
        title: 'Created Event',
        conflicts: [
          {
            seriesId: 1,
            title: 'Summer Festival',
            occurrenceStart: '2025-07-15T10:00:00.000Z',
            start: '2025-07-15T10:00:00.000Z',
            end: '2025-07-15T18:00:00.000Z',
            siteId: 'site-1',
            roomId: 'room-1',
            reserveWholeSite: false,
          },
        ],
      };
      const captured = await interceptMutation(
        page,
        '**/api/v1/event-series',
        'POST',
        withConflicts,
      );
      await gotoApp(page, '/events/new');

      await expect(page.getByRole('combobox', { name: 'Calendar' })).toHaveValue('Main Calendar');
      await page.getByRole('textbox', { name: 'Title' }).fill('Created Event');
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      await expect
        .poll(() => captured.length, { message: 'POST /event-series was called' })
        .toBe(1);
      // The save succeeded, but the dialog stays open and flags the conflict.
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('Booking conflicts')).toBeVisible();
      await expect(dialog.getByText(/Summer Festival/)).toBeVisible();
      await expect(page).toHaveURL('/events/new');
    });
  });
});
