import {
  ActionIcon,
  Alert,
  Button,
  CopyButton,
  Group,
  Paper,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getApiErrorMessage,
  useGetCalendarFeedTokenQuery,
  useRotateCalendarFeedTokenMutation,
} from '../../api/index.js';
import { QueryState } from '../../components/QueryState/index.js';

/** Feed content scope, mirroring the `scope` query parameter of the feed endpoint. */
type FeedScope = 'involved' | 'all' | 'team' | 'mine';

const SCOPE_OPTIONS: FeedScope[] = ['involved', 'all', 'team', 'mine'];

/**
 * Builds the personal feed URL for the given token and scope. The time range
 * is left to the backend default (a rolling window around each refresh), so
 * no start/end parameters are added here.
 */
function buildFeedUrl(token: string, scope: FeedScope): string {
  const params = new URLSearchParams({ token, scope });
  return `${window.location.origin}/api/v1/calendar-feed.ics?${params.toString()}`;
}

/**
 * Account settings card for the personal iCalendar feed: the user picks the
 * content via the scope selector, sees the matching feed URL (which contains
 * the private feed token) to subscribe to in Google Calendar or another
 * calendar app, and can copy or rotate it.
 */
function CalendarFeedCard() {
  const { t } = useTranslation();
  const query = useGetCalendarFeedTokenQuery();
  const [rotate, { isLoading: rotating }] = useRotateCalendarFeedTokenMutation();
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<FeedScope>('involved');

  const handleRotate = async () => {
    setError(null);
    try {
      await rotate().unwrap();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <Paper shadow="sm" p="lg" mt="lg">
      <Title order={5} mb="md">
        {t('account.calendarFeed.title')}
      </Title>
      <Text size="sm" c="dimmed" mb="md">
        {t('account.calendarFeed.description')}
      </Text>

      {error && (
        <Alert color="red" variant="light" mb="md" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <QueryState query={query}>
        {data => {
          // The endpoint generates a token on first call, so it is never null.
          const feedUrl = buildFeedUrl(data.calendarFeedToken, scope);
          const googleCalendarUrl = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(feedUrl)}`;
          return (
            <>
              <Stack gap="md">
                <Select
                  label={t('account.calendarFeed.scope')}
                  data={SCOPE_OPTIONS.map(option => ({
                    value: option,
                    label: t(`account.calendarFeed.scope_${option}`),
                  }))}
                  value={scope}
                  onChange={value => {
                    if (value) setScope(value as FeedScope);
                  }}
                />
              </Stack>
              <Group align="flex-end" wrap="nowrap" mt="md">
                <TextInput
                  label={t('account.calendarFeed.feedUrl')}
                  value={feedUrl}
                  readOnly
                  style={{ flex: 1 }}
                  onFocus={event => event.target.select()}
                />
                <CopyButton value={feedUrl}>
                  {({ copied, copy }) => (
                    <ActionIcon
                      variant={copied ? 'filled' : 'default'}
                      color={copied ? 'teal' : 'gray'}
                      onClick={copy}
                      aria-label={t('account.calendarFeed.copy')}
                      title={t('account.calendarFeed.copy')}
                    >
                      {copied ? '✓' : '⧉'}
                    </ActionIcon>
                  )}
                </CopyButton>
              </Group>
              <Alert color="yellow" variant="light" mt="md" role="note">
                {t('account.calendarFeed.privateWarning')}
              </Alert>
              <Group mt="md">
                <Button
                  component="a"
                  href={googleCalendarUrl}
                  target="_blank"
                  rel="noreferrer"
                  variant="default"
                >
                  {t('account.calendarFeed.addToGoogleCalendar')}
                </Button>
                <Button variant="light" color="red" onClick={handleRotate} loading={rotating}>
                  {t('account.calendarFeed.rotate')}
                </Button>
              </Group>
              <Text size="xs" c="dimmed" mt="sm">
                {t('account.calendarFeed.rotateHint')}
              </Text>
            </>
          );
        }}
      </QueryState>
    </Paper>
  );
}

export default CalendarFeedCard;
