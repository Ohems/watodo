import { api } from './base.js';

export interface DemoStatus {
  demo: boolean;
}

// The session token itself is not part of the response: the backend sets
// it as an httpOnly cookie.
export interface DemoEnterResult {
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
