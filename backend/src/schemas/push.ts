import { z } from 'zod';
import { MAX_PUSH_FIELD_LENGTH } from './common.js';

/**
 * Body of the push subscription registration endpoint. Matches the shape of
 * `PushSubscription.toJSON()` in the browser.
 */
export const pushSubscriptionRegisterSchema = z.object({
  endpoint: z.string().url().max(MAX_PUSH_FIELD_LENGTH),
  keys: z.object({
    p256dh: z.string().min(1).max(MAX_PUSH_FIELD_LENGTH),
    auth: z.string().min(1).max(MAX_PUSH_FIELD_LENGTH),
  }),
  userAgent: z.string().max(MAX_PUSH_FIELD_LENGTH).optional(),
});

/** Path params of the push subscription delete endpoint. */
export const pushSubscriptionParamsSchema = z.object({
  subscriptionId: z.coerce.number().int().positive(),
});

export type PushSubscriptionRegister = z.infer<typeof pushSubscriptionRegisterSchema>;
export type PushSubscriptionParams = z.infer<typeof pushSubscriptionParamsSchema>;
