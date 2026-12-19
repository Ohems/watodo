import { Alert, Anchor, Box, Button, Center, Loader, Paper, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  api,
  getApiErrorMessage,
  getLoginUrl,
  useEnterDemoMutation,
  useGetAuthProvidersQuery,
  useGetDemoStatusQuery,
} from '../../api/index.js';
import { useAppDispatch } from '../../hooks/redux.js';

function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { data: demoStatus } = useGetDemoStatusQuery();
  const { data, isError } = useGetAuthProvidersQuery();
  const [enterDemo, { isLoading: isEnteringDemo, error: demoError }] = useEnterDemoMutation();
  const [demoLocalError, setDemoLocalError] = useState<string | null>(null);
  // No hardcoded fallback: the provider list always comes from the API (the
  // E2E tests mock it). A failed request means the endpoint did not respond
  // successfully (backend down or erroring), shown as a service-down message;
  // an empty list means the server is up but has no login methods configured.
  const providers = data?.providers ?? null;

  // The backend redirects back here after the provider callback.
  const returnUrl = window.location.href;

  const isDemo = demoStatus?.demo === true;

  const handleEnterDemo = async () => {
    setDemoLocalError(null);
    try {
      // The backend sets the session as an httpOnly cookie on this response.
      await enterDemo().unwrap();
      // The current-user query already resolved with an error (no session at
      // page load); reset the API state so it refetches with the new cookie
      // and the app switches from the login page to the main UI.
      dispatch(api.util.resetApiState());
      navigate('/');
    } catch (error) {
      setDemoLocalError(getApiErrorMessage(error));
    }
  };

  return (
    <Center style={{ minHeight: '100vh', padding: 16 }}>
      <Paper shadow="md" style={{ width: '100%', maxWidth: 400 }}>
        <Box
          style={{
            backgroundColor: 'var(--mantine-color-blue-7)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '32px 0',
          }}
        >
          <Box
            component="img"
            src="/logo_white.svg"
            alt={t('login.logoAlt')}
            style={{ display: 'block', width: 200, height: 'auto' }}
          />
        </Box>
        <Stack align="center" gap="md" p="xl">
          {isDemo ? (
            <>
              <Text c="dimmed">{t('login.demoDescription')}</Text>
              <Button fullWidth loading={isEnteringDemo} onClick={() => void handleEnterDemo()}>
                {t('login.enterDemo')}
              </Button>
              {(demoLocalError || demoError) && (
                <Alert color="red" variant="light">
                  {demoLocalError ?? getApiErrorMessage(demoError)}
                </Alert>
              )}
            </>
          ) : (
            <>
              <Text c="dimmed">{t('login.signInToContinue')}</Text>
              {isError ? (
                <Alert color="red" variant="light">
                  {t('login.serviceUnavailable')}
                </Alert>
              ) : providers === null ? (
                <Loader />
              ) : providers.length === 0 ? (
                <Text c="dimmed" size="sm">
                  {t('login.noProviders')}
                </Text>
              ) : (
                providers.map(provider => (
                  <Button
                    key={provider.id}
                    component="a"
                    href={getLoginUrl(provider.id, returnUrl)}
                    variant="outline"
                    fullWidth
                  >
                    {t('login.signInWith', { provider: provider.name })}
                  </Button>
                ))
              )}
            </>
          )}
        </Stack>
        <Text ta="center" size="sm" c="dimmed">
          <Anchor component={RouterLink} to="/privacy">
            {t('privacy.title')}
          </Anchor>
        </Text>
      </Paper>
    </Center>
  );
}

export default LoginPage;
