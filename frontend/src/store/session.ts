import { createAsyncThunk } from '@reduxjs/toolkit';
import { api, authApi, usersApi } from '../api/index.js';
import type { AppDispatch } from './index.js';

/**
 * Logs out on the server (best effort) and resets the cached API state. The
 * server clears the httpOnly auth cookie; resetting the API state makes the
 * active current-user query refetch without a valid session, which switches the
 * app to the login screen.
 */
export const logout = createAsyncThunk<void, void, { dispatch: AppDispatch }>(
  'user/logout',
  async (_, { dispatch }) => {
    try {
      await dispatch(authApi.endpoints.logout.initiate()).unwrap();
    } catch {
      // Log out locally even when the server call fails.
    }
    dispatch(api.util.resetApiState());
  },
);

/** Deletes the current user's account and clears the local session. */
export const deleteCurrentUser = createAsyncThunk<void, void, { dispatch: AppDispatch }>(
  'user/deleteCurrentUser',
  async (_, { dispatch }) => {
    await dispatch(usersApi.endpoints.deleteCurrentUser.initiate()).unwrap();
    dispatch(api.util.resetApiState());
  },
);
