import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';

/** True when the caller holds the permission: super admins always do, staff only when granted. */
export const hasPermission = (actor: AuthenticatedUser, permission: Permission): boolean => {
  if (actor.role === UserRole.SUPER_ADMIN) return true;
  return actor.role === UserRole.STAFF && (actor.permissions ?? []).includes(permission);
};

/**
 * Store managers act on platform-owned products and on any vendor's product. Super admins and
 * staff with the products permission both qualify.
 */
export const isStoreManager = (actor: AuthenticatedUser): boolean =>
  hasPermission(actor, Permission.PRODUCTS);
