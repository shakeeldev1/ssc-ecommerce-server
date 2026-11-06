import { SetMetadata } from '@nestjs/common';
import { Permission } from '@/modules/team/enums/permission.enum';

export const PERMISSION_KEY = 'permission';

/**
 * Lets staff members with this permission into a route. Super admins and the roles listed on
 * @Roles() still pass as before. Requires RolesGuard to be active.
 */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION_KEY, permission);
