import { Alert, Badge, Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getApiErrorMessage,
  useGetSessionsQuery,
  useRevokeOtherSessionsMutation,
  useRevokeSessionMutation,
} from '../../api/index.js';
import { QueryState } from '../../components/QueryState/index.js';
import { describeUserAgent } from '../../format.js';
import { useFormatters } from '../../hooks/use-formatters.js';
import type { UserSession } from '../../types/index.js';

/**
 * Account settings card listing the user's login sessions (devices). Each
 * session shows a device label derived from its user agent and when it was
 * last active; other sessions can be logged out individually or all at once.
 * The current session is badged and has no revoke button here (use the
 * regular logout instead).
 */
function SessionsCard() {
  const { t } = useTranslation();
  const { formatDateTime } = useFormatters();
  const query = useGetSessionsQuery();
  const [revokeSession] = useRevokeSessionMutation();
  const [revokeOtherSessions, { isLoading: revokingAll }] = useRevokeOtherSessionsMutation();
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);

  const handleRevoke = async (session: UserSession) => {
    setError(null);
    setRevokingId(session.id);
    try {
      await revokeSession(session.id).unwrap();
    } catch (err) {
      setError(getApiErrorMessage(err) || t('account.sessions.revokeFailed'));
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeAll = async () => {
    setError(null);
    try {
      await revokeOtherSessions().unwrap();
    } catch (err) {
      setError(getApiErrorMessage(err) || t('account.sessions.revokeAllFailed'));
    }
  };

  return (
    <Paper shadow="sm" p="lg" mt="lg">
      <Title order={5} mb="md">
        {t('account.sessions.title')}
      </Title>
      <Text size="sm" c="dimmed" mb="md">
        {t('account.sessions.description')}
      </Text>

      {error && (
        <Alert color="red" variant="light" mb="md" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <QueryState query={query}>
        {sessions => {
          const otherSessions = sessions.filter(session => !session.isCurrent);
          return (
            <>
              <Stack gap="sm">
                {sessions.map(session => (
                  <Group key={session.id} justify="space-between" gap="md" wrap="nowrap">
                    <div>
                      <Group gap="xs">
                        <Text size="sm" fw={500}>
                          {describeUserAgent(session.userAgent) ??
                            t('account.sessions.unknownDevice')}
                        </Text>
                        {session.isCurrent && (
                          <Badge size="sm" variant="light" color="blue">
                            {t('account.sessions.thisDevice')}
                          </Badge>
                        )}
                      </Group>
                      <Text size="xs" c="dimmed">
                        {t('account.sessions.lastActive', {
                          date: formatDateTime(session.lastUsedAt),
                        })}
                      </Text>
                    </div>
                    {!session.isCurrent && (
                      <Button
                        variant="outline"
                        size="xs"
                        loading={revokingId === session.id}
                        onClick={() => handleRevoke(session)}
                      >
                        {t('account.sessions.revoke')}
                      </Button>
                    )}
                  </Group>
                ))}
              </Stack>
              {otherSessions.length > 0 && (
                <Button
                  variant="light"
                  color="red"
                  mt="md"
                  loading={revokingAll}
                  onClick={handleRevokeAll}
                >
                  {t('account.sessions.revokeAll')}
                </Button>
              )}
            </>
          );
        }}
      </QueryState>
    </Paper>
  );
}

export default SessionsCard;
