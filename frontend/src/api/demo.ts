import { api } from './base.js';

export interface DemoStatus {
  demo: boolean;
}

export interface DemoEnterResult {
  token: string;
  userId: string;
  userName: string;
}

export const demoApi = api.injectEndpoints({
  endpoints: build => ({
    getDemoStatus: build.query<DemoStatus, void>({
      query: () => '/api/v1/demo/status',
    }),
    enterDemo: build.mutation<DemoEnterResult, void>({
      query: () => ({
        url: '/api/v1/demo/enter',
        method: 'POST',
      }),
    }),
  }),
});

export const { useGetDemoStatusQuery, useEnterDemoMutation } = demoApi;
