import { Button, Center, Stack, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useGetInstanceConfigQuery } from '../../api/index.js';

export default function NoOrganizationPage() {
  const { t } = useTranslation();
  const { data: instanceConfig } = useGetInstanceConfigQuery();

  const waitingForApproval = !instanceConfig?.autoApproveUsers;

  return (
    <Center style={{ minHeight: '60vh', padding: 16 }}>
      <Stack align="center" gap="md">
        <Title order={2}>{t('noOrganization.title')}</Title>
        <Text c="dimmed" ta="center" maw={480}>
          {waitingForApproval
            ? t('noOrganization.waitingForApproval')
            : t('noOrganization.message')}
        </Text>
        <Button component={RouterLink} to="/account" variant="filled">
          {t('noOrganization.goToAccount')}
        </Button>
      </Stack>
    </Center>
  );
}
