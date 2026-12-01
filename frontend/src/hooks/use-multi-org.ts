import { useGetInstanceConfigQuery } from '../api/index.js';

/**
 * Whether this instance runs in multi-organization mode (MULTI_ORG=true on the
 * backend). Defaults to false (single-org mode) while the instance config is
 * still loading or failed, matching the backend default: the organization
 * selector and organization name badges stay hidden.
 */
export function useMultiOrg(): boolean {
  const { data } = useGetInstanceConfigQuery();
  return data?.multiOrg ?? false;
}
