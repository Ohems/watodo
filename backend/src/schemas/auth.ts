import { z } from 'zod';
import { MAX_AUTH_PARAM_LENGTH } from './common.js';

export const providerSchema = z.enum(['discord', 'google', 'microsoft']);

// Note: no client-supplied `state` here. The OAuth state is always generated
// server-side and bound to the browser via a cookie (see the auth controller).
export const loginQuerySchema = z.object({
  returnUrl: z.string().max(MAX_AUTH_PARAM_LENGTH).optional(),
});

export const callbackQuerySchema = z.object({
  code: z.string().max(MAX_AUTH_PARAM_LENGTH).optional(),
  state: z.string().max(MAX_AUTH_PARAM_LENGTH).optional(),
});

export const linkRequestSchema = z.object({
  returnUrl: z.string().min(1).max(MAX_AUTH_PARAM_LENGTH).optional(),
});

export type AuthProviderParam = z.infer<typeof providerSchema>;
export type LinkRequest = z.infer<typeof linkRequestSchema>;
