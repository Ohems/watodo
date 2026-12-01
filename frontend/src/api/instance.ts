import type { InstanceConfig } from '../types/index.js';
import { api } from './base.js';

export const instanceApi = api.injectEndpoints({
  endpoints: build => ({
    getInstanceConfig: build.query<InstanceConfig, void>({
      query: () => '/api/v1/instance-config',
    }),
  }),
});

export const { useGetInstanceConfigQuery } = instanceApi;
