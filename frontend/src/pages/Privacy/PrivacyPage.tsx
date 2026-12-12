import { Anchor, Center, Paper, Stack, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';

const SECTIONS = ['data', 'purposes', 'thirdParties', 'retention', 'rights', 'security'] as const;

/**
 * Public privacy notice (GDPR Art. 13/14 style). Rendered without
 * authentication so it is reachable from the login page; linked from the
 * account page as well.
 */
export default function PrivacyPage() {
  const { t } = useTranslation();
  return (
    <Center style={{ minHeight: '100vh', padding: 16 }}>
      <Paper shadow="md" style={{ width: '100%', maxWidth: 720 }} p="xl">
        <Stack gap="md">
          <Title order={1}>{t('privacy.title')}</Title>
          <Text c="dimmed">{t('privacy.intro')}</Text>
          {SECTIONS.map(section => (
            <Stack key={section} gap={4}>
              <Title order={2} size="h3">
                {t(`privacy.${section}.title`)}
              </Title>
              <Text>{t(`privacy.${section}.body`)}</Text>
            </Stack>
          ))}
          <Text size="sm" c="dimmed">
            <Anchor component={RouterLink} to="/">
              {t('error.goHome')}
            </Anchor>
          </Text>
        </Stack>
      </Paper>
    </Center>
  );
}
