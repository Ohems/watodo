import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/api-mock.js';
import { renderWithProviders } from '../../test/test-utils.js';
import AttachmentsSection from './AttachmentsSection.js';

const ORG_ID = 'org-1';

function setupApi(attachmentsEnabled: boolean, demoMode = false, items: unknown[] = []) {
  const api = mockApi();
  api.on('GET', '/api/v1/instance-config', {
    multiOrg: true,
    attachmentsEnabled,
    demoMode,
  });
  api.on('GET', /\/api\/v1\/organizations\/org-1\/attachments/, items);
  return api;
}

function renderSection(canManage: boolean) {
  return renderWithProviders(
    <AttachmentsSection
      organizationId={ORG_ID}
      entityType="organization"
      entityId={ORG_ID}
      canManage={canManage}
    />,
  );
}

const attachment = {
  id: 'att-1',
  organizationId: ORG_ID,
  entityType: 'organization',
  entityId: ORG_ID,
  kind: 'file',
  filename: 'notes.txt',
  contentType: 'text/plain',
  sizeBytes: 5,
  uploadedBy: 'user-1',
  createdAt: '2025-01-01T00:00:00.000Z',
};

describe('AttachmentsSection', () => {
  it('renders nothing when object storage is not configured', async () => {
    setupApi(false);
    renderSection(true);
    // Wait until the instance config has loaded, then the section must stay hidden.
    await waitFor(() => {
      expect(screen.queryByText('Attachments')).not.toBeInTheDocument();
      expect(screen.queryByText('No attachments yet.')).not.toBeInTheDocument();
    });
  });

  it('lists attachments and shows the upload button when storage is configured', async () => {
    setupApi(true, false, [attachment]);
    renderSection(true);
    expect(await screen.findByText('notes.txt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'notes.txt' });
    expect(link).toHaveAttribute('href', '/api/v1/attachments/att-1/download');
    // Opens in a new tab instead of navigating away from the app.
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('shows an empty state when there are no attachments', async () => {
    setupApi(true);
    renderSection(true);
    expect(await screen.findByText('No attachments yet.')).toBeInTheDocument();
  });

  it('hides upload and delete in demo mode but keeps the list visible', async () => {
    setupApi(true, true, [attachment]);
    renderSection(true);
    expect(await screen.findByText('notes.txt')).toBeInTheDocument();
    expect(screen.getByText('Attachments are read-only in demo mode.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('hides upload and delete without the manage permission', async () => {
    setupApi(true, false, [attachment]);
    renderSection(false);
    expect(await screen.findByText('notes.txt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });
});
