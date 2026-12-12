import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../test/api-mock.js';
import { renderWithProviders } from '../test/test-utils.js';
import NoOrganizationPage from './NoOrganizationPage/NoOrganizationPage.js';
import PrivacyPage from './Privacy/PrivacyPage.js';

describe('ErrorPage', () => {
  it('renders error message', async () => {
    const router = createMemoryRouter(
      [{ path: '*', element: <ErrorPageComponent />, errorElement: <ErrorPageComponent /> }],
      { initialEntries: ['/'] },
    );
    render(
      <MantineProvider>
        <RouterProvider router={router} />
      </MantineProvider>,
    );
    expect(await screen.findByText('Oops!')).toBeInTheDocument();
  });
});

import ErrorPageComponent from './ErrorPage/ErrorPage.js';

describe('NoOrganizationPage', () => {
  it('renders waiting-for-approval message when auto-approve is off', async () => {
    const api = mockApi();
    api.on('GET', '/api/v1/instance-config', {
      multiOrg: false,
      attachmentsEnabled: false,
      demoMode: false,
      autoApproveUsers: false,
    });
    renderWithProviders(<NoOrganizationPage />);
    expect(await screen.findByText('No Organisation')).toBeInTheDocument();
    expect(await screen.findByText(/administrator needs to approve/i)).toBeInTheDocument();
  });

  it('renders contact-admin message when auto-approve is on', async () => {
    const api = mockApi();
    api.on('GET', '/api/v1/instance-config', {
      multiOrg: false,
      attachmentsEnabled: false,
      demoMode: false,
      autoApproveUsers: true,
    });
    renderWithProviders(<NoOrganizationPage />);
    expect(await screen.findByText('No Organisation')).toBeInTheDocument();
    expect(await screen.findByText(/not a member of any organisation/i)).toBeInTheDocument();
  });
});

describe('PrivacyPage', () => {
  it('renders the privacy notice with all sections', async () => {
    renderWithProviders(<PrivacyPage />);
    expect(await screen.findByRole('heading', { name: 'Privacy notice' })).toBeInTheDocument();
    for (const section of [
      'Data we process',
      'Purposes and legal basis',
      'Third-party services',
      'Retention',
      'Your rights',
      'Security',
    ]) {
      expect(screen.getByRole('heading', { name: section })).toBeInTheDocument();
    }
  });
});
