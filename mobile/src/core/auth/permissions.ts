/**
 * What the signed-in person may use in the app (custom staff roles).
 * Reads the permissions whoami returned (shared/features.ts). Screens use
 *   const { canWrite } = usePermission('menu');
 * to hide add/edit/delete buttons when the role is view-only. The server and
 * Firestore rules enforce the same permissions.
 */
import { useAuthStore } from '@/core/auth/useAuthStore';
import { can, canSee, type Access, type FeatureKey, type Permissions } from '@shared/features';

export function usePerms(): Permissions {
  return useAuthStore((s) => s.user?.perms) ?? {};
}

export function useIsAdmin(): boolean {
  return useAuthStore((s) => s.user?.role === 'admin');
}

export function usePermission(feature: FeatureKey): { canRead: boolean; canWrite: boolean; canSee: boolean } {
  const perms = usePerms();
  return { canRead: can(perms, feature, 'read'), canWrite: can(perms, feature, 'write'), canSee: canSee(perms, feature) };
}

export function useCan(feature: FeatureKey, access: Access = 'read'): boolean {
  return can(usePerms(), feature, access);
}
