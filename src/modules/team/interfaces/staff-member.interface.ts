import { Permission } from '@/modules/team/enums/permission.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

export interface StaffMember {
  id: string;
  email: string;
  fullName: string;
  status: UserStatus;
  permissions: Permission[];
  createdAt: Date;
}
