import { z } from 'zod';
import { MAX_AUTH_PARAM_LENGTH } from './common.js';

export const providerSchema = z.enum(['discord', 'google', 'microsoft']);

export const loginQuerySchema = z.object({
  state: z.string().max(MAX_AUTH_PARAM_LENGTH).optional(),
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
