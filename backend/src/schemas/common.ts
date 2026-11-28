import { z } from 'zod';

export const incrementalSchema = z.number().int().min(0);
export const createdAtSchema = z.coerce.date();
export const updatedAtSchema = z.coerce.date();

// --- Max lengths for free-text fields (DoS hardening: caps how much data a
// single request can push into the database) ---

/** Max length for short name/title fields. */
export const MAX_NAME_LENGTH = 200;
/** Max length for event series titles. */
export const MAX_TITLE_LENGTH = 500;
/** Max length for long description fields. */
export const MAX_DESCRIPTION_LENGTH = 10_000;
/** Max length for comment bodies and notes. */
export const MAX_BODY_LENGTH = 5_000;
/** Max length for a search query string. */
export const MAX_SEARCH_LENGTH = 200;
/** Max length for a postal address. */
export const MAX_ADDRESS_LENGTH = 1_000;
/** Max length for an info slot value. */
export const MAX_VALUE_LENGTH = 10_000;
/** Max length for an OAuth state/code/returnUrl parameter. */
export const MAX_AUTH_PARAM_LENGTH = 2_000;
/** Max length for a web push endpoint URL or key. */
export const MAX_PUSH_FIELD_LENGTH = 2_000;

// --- Paginated table query ---

export const tableQuerySchema = z.object({
  page: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  search: z.string().max(MAX_SEARCH_LENGTH).optional(),
});

export type TableQuery = z.infer<typeof tableQuerySchema>;
