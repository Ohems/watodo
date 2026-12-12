import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { badRequest } from '../http-error.js';
import { createLogger } from '../logger.js';
import { getAuth } from '../middleware/auth.js';
import {
  callbackQuerySchema,
  linkRequestSchema,
  loginQuerySchema,
  providerSchema,
} from '../schemas/index.js';
import {
  getProvider,
  PROVIDER_NAMES,
  SUPPORTED_PROVIDERS,
} from '../services/auth-providers/index.js';
import { handleNewLogin, logout, startLogin } from '../services/auth-service.js';

const logger = createLogger('auth-controller');

type ProviderRequest = FastifyRequest<{ Params: { provider: string } }>;

/**
 * Name of the short-lived cookie that binds an OAuth `state` to the browser
 * that started the flow. The callback only accepts a state that matches this
 * cookie, which prevents login CSRF (an attacker completing a login flow
 * with their own account and tricking the victim into opening the callback
 * URL).
 */
export const OAUTH_STATE_COOKIE = 'oauth_state';

function setOAuthStateCookie(reply: FastifyReply, state: string): void {
  reply.setCookie(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 20 * 60,
  });
}

/**
 * Validates a post-login redirect target: only relative paths (never
 * protocol-relative `//host`) or absolute URLs on the configured app origin
 * are allowed, so the OAuth callback cannot be abused as an open redirect.
 */
function parseReturnUrl(returnUrl: string): string {
  if (returnUrl.startsWith('/') && !returnUrl.startsWith('//')) return returnUrl;
  try {
    if (new URL(returnUrl).origin === new URL(config.appUrl).origin) return returnUrl;
  } catch {
    // Not an absolute URL; rejected below.
  }
  throw badRequest('Invalid return URL!');
}

export async function providersHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  logger.trace('authController.providers');

  const providers = SUPPORTED_PROVIDERS.map(id => ({
    id,
    name: PROVIDER_NAMES[id],
    configured: getProvider(id).isConfigured,
  }));

  return reply.status(200).send({ providers });
}

export async function login(request: ProviderRequest, reply: FastifyReply): Promise<void> {
  logger.trace('authController.login');

  const providerId = providerSchema.parse(request.params.provider);
  const provider = getProvider(providerId);
  if (!provider.isConfigured) {
    return reply
      .status(400)
      .send({ error: `Authentication provider '${providerId}' is not configured!` });
  }

  const query = loginQuerySchema.parse(request.query);
  // The state is always generated server-side (never taken from the client)
  // and bound to this browser via a short-lived cookie that the callback
  // checks, so the flow cannot be used for a login CSRF attack.
  const state = randomUUID();
  const returnUrl = parseReturnUrl(query.returnUrl ?? '/');
  const userAgent = request.headers['user-agent'] ?? '';

  logger.debug(`New ${providerId} login flow with return URL ${returnUrl}`);

  await startLogin(state, returnUrl, userAgent);
  setOAuthStateCookie(reply, state);

  logger.debug(`Redirecting to ${providerId} OAuth`);
  return reply.redirect(provider.getAuthorizationUrl(state));
}

export async function callback(request: ProviderRequest, reply: FastifyReply): Promise<void> {
  logger.trace('authController.callback');

  const providerId = providerSchema.parse(request.params.provider);
  const query = callbackQuerySchema.parse(request.query ?? {});

  if (!query.code || !query.state) {
    return reply.status(400).send({ error: 'Missing code or state parameter!' });
  }

  // The state must match the cookie set when the flow was started in this
  // browser; otherwise the callback URL was not initiated by this browser.
  const stateCookie = request.cookies?.[OAUTH_STATE_COOKIE];
  if (!stateCookie || stateCookie !== query.state) {
    reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    return reply.status(400).send({ error: 'Invalid or missing OAuth state cookie!' });
  }
  reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });

  const { token, returnUrl, error } = await handleNewLogin(providerId, query.code, query.state);

  if (error) {
    // Account-linking flows report failures by redirecting back with the
    // error message so the account page can show it.
    const separator = returnUrl.includes('?') ? '&' : '?';
    return reply.redirect(`${returnUrl}${separator}linkError=${encodeURIComponent(error)}`);
  }

  if (token) {
    reply.setCookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
  }

  return reply.redirect(returnUrl);
}

/**
 * Starts an OAuth flow that connects the provider account to the currently
 * logged-in user's account instead of logging in. Returns the provider's
 * authorization URL; the SPA navigates to it.
 */
export async function linkHandler(request: ProviderRequest, reply: FastifyReply): Promise<void> {
  logger.trace('authController.link');

  const providerId = providerSchema.parse(request.params.provider);
  const provider = getProvider(providerId);
  if (!provider.isConfigured) {
    return reply
      .status(400)
      .send({ error: `Authentication provider '${providerId}' is not configured!` });
  }

  const auth = getAuth(request);
  if (!auth) {
    return reply.status(401).send({ error: 'Not authenticated!' });
  }

  const body = linkRequestSchema.parse(request.body ?? {});
  const returnUrl = parseReturnUrl(body.returnUrl ?? '/account');
  const state = randomUUID();
  const userAgent = request.headers['user-agent'] ?? '';

  logger.debug(`New ${providerId} account link flow for user ${auth.user.id}`);

  await startLogin(state, returnUrl, userAgent, auth.token);
  setOAuthStateCookie(reply, state);

  return reply.status(200).send({ authorizationUrl: provider.getAuthorizationUrl(state) });
}

export async function logoutHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  logger.trace('authController.logout');

  const token =
    (request.headers['x-token'] as string | undefined)?.trim() ?? request.cookies?.token;

  if (!token) {
    return reply.status(401).send({ error: 'Missing auth token!' });
  }

  await logout(token);

  reply.clearCookie('token', { path: '/' });

  return reply.status(200).send({ success: true });
}
