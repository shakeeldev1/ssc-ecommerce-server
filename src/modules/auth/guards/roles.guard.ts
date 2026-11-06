import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { hasPermission } from '@/modules/auth/access/permissions';
import { PERMISSION_KEY } from '@/modules/auth/decorators/require-permission.decorator';
import { ROLES_KEY } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/**
 * A route is open to a caller who holds one of its @Roles(), or who holds its @RequirePermission()
 * (staff members are let in through the permission, never through a role).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, targets);
    const requiredPermission = this.reflector.getAllAndOverride<Permission | undefined>(
      PERMISSION_KEY,
      targets,
    );

    if ((!requiredRoles || requiredRoles.length === 0) && !requiredPermission) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const user = request.user;

    if (user && requiredRoles?.includes(user.role)) {
      return true;
    }
    if (user && requiredPermission && hasPermission(user, requiredPermission)) {
      return true;
    }

    throw new ForbiddenException('You do not have permission to access this resource');
  }
}
