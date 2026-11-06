import { UserRole } from '@/modules/users/enums/user-role.enum';
import { Permission } from '@/modules/team/enums/permission.enum';

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  /** Only meaningful for staff; super admins hold every permission implicitly. */
  permissions: Permission[];
}
