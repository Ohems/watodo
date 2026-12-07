import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Group,
  List,
  Loader,
  Paper,
  Text,
  Title,
} from '@mantine/core';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getAttachmentDownloadUrl,
  useDeleteAttachmentMutation,
  useGetAttachmentsQuery,
  useGetInstanceConfigQuery,
  useUploadAttachmentMutation,
} from '../../api/index.js';
import type { AttachmentEntityType } from '../../types/index.js';
import { QueryError } from '../QueryState/index.js';

interface AttachmentsSectionProps {
  organizationId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  /** Whether the current user may upload/delete attachments of this entity. */
  canManage: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Attachment list with upload/delete for one entity (organization, team,
 * event series, event occurrence, user, work role). Renders nothing when the
 * instance has no S3 object storage configured. In demo mode the section is
 * visible but read-only (uploads and deletes are hidden).
 */
export default function AttachmentsSection({
  organizationId,
  entityType,
  entityId,
  canManage,
}: AttachmentsSectionProps) {
  const { t } = useTranslation();
  const { data: instanceConfig } = useGetInstanceConfigQuery();
  const attachmentsQuery = useGetAttachmentsQuery(
    { organizationId, entityType, entityId },
    { skip: !instanceConfig?.attachmentsEnabled },
  );
  const [uploadAttachment, { isLoading: uploading }] = useUploadAttachmentMutation();
  const [deleteAttachment] = useDeleteAttachmentMutation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  if (!instanceConfig?.attachmentsEnabled) return null;
  const readOnly = instanceConfig.demoMode;
  const canWrite = canManage && !readOnly;

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    try {
      await uploadAttachment({ organizationId, entityType, entityId, file }).unwrap();
    } catch {
      setError(t('common.serverUnreachable'));
    }
  };

  const handleDelete = async (attachmentId: string) => {
    setError(null);
    try {
      await deleteAttachment({ attachmentId, entityType, entityId }).unwrap();
    } catch {
      setError(t('common.serverUnreachable'));
    }
  };

  return (
    <Paper shadow="sm" p="lg" mt="lg">
      <Group justify="space-between" mb="md">
        <Title order={5}>{t('attachments.title')}</Title>
        {canWrite && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              style={{ display: 'none' }}
              onChange={event => {
                void handleUpload(event.currentTarget.files?.[0] ?? null);
                event.currentTarget.value = '';
              }}
            />
            <Button
              size="xs"
              variant="light"
              loading={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {t('attachments.upload')}
            </Button>
          </>
        )}
      </Group>
      {readOnly && (
        <Alert color="blue" variant="light" mb="md">
          {t('attachments.demoReadOnly')}
        </Alert>
      )}
      {error && (
        <Alert color="red" variant="light" mb="md" role="alert">
          {error}
        </Alert>
      )}
      {attachmentsQuery.isError ? (
        <QueryError />
      ) : attachmentsQuery.isLoading || attachmentsQuery.data === undefined ? (
        <Loader size="sm" aria-label={t('common.loading')} />
      ) : attachmentsQuery.data.length === 0 ? (
        <Text c="dimmed" size="sm">
          {t('attachments.empty')}
        </Text>
      ) : (
        <List size="sm">
          {attachmentsQuery.data.map(attachment => (
            <List.Item
              key={attachment.id}
              icon={
                canWrite ? (
                  <ActionIcon
                    color="red"
                    variant="subtle"
                    size="sm"
                    aria-label={t('attachments.delete')}
                    onClick={() => void handleDelete(attachment.id)}
                  >
                    ×
                  </ActionIcon>
                ) : undefined
              }
            >
              <Anchor
                href={getAttachmentDownloadUrl(attachment.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {attachment.filename}
              </Anchor>{' '}
              <Text span c="dimmed" size="xs">
                ({formatSize(attachment.sizeBytes)})
              </Text>
            </List.Item>
          ))}
        </List>
      )}
    </Paper>
  );
}
