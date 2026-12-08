import { useGetCurrentUserQuery } from '../api/index.js';

/** The admin permission bypasses all other permission checks. */
const ADMIN_PERMISSION = 'admin';

export interface UsePermissionsResult {
  /** The current user's effective permission codes (empty while loading). */
  permissions: string[];
  /** True when the current user holds the admin permission. */
  isAdmin: boolean;
  /** True when the user has the given permission (or admin). */
  hasPermission: (permission: string) => boolean;
  /** True when the user has any of the given permissions (or admin). */
  hasAnyPermission: (...permissions: string[]) => boolean;
  /** True when the user has all of the given permissions (or admin). */
  hasAllPermissions: (...permissions: string[]) => boolean;
}

/**
 * Shared permission checks based on the current user's effective permissions.
 * The admin permission bypasses every check.
 */
export function usePermissions(): UsePermissionsResult {
  const { data: currentUser } = useGetCurrentUserQuery();
  const permissions = currentUser?.permissions ?? [];
  const isAdmin = permissions.includes(ADMIN_PERMISSION);

  const hasPermission = (permission: string): boolean =>
    isAdmin || permissions.includes(permission);

  const hasAnyPermission = (...perms: string[]): boolean =>
    isAdmin || perms.some(p => permissions.includes(p));

  const hasAllPermissions = (...perms: string[]): boolean =>
    isAdmin || perms.every(p => permissions.includes(p));

  return { permissions, isAdmin, hasPermission, hasAnyPermission, hasAllPermissions };
}

/** Convenience hook: true when the user can read with the given permission. */
export function useCanRead(permission: string): boolean {
  return usePermissions().hasPermission(permission);
}

/** Convenience hook: true when the user can write with the given permission. */
export function useCanWrite(permission: string): boolean {
  return usePermissions().hasPermission(permission);
}
