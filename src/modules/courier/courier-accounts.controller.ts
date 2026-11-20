import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  CreateCourierLoginDto,
  SetCourierAdminDto,
  SetCourierLoginStatusDto,
} from '@/modules/courier/dto/courier-login.dto';
import {
  CourierAccountsService,
  CourierLoginView,
} from '@/modules/courier/services/courier-accounts.service';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** Admin: the logins a courier company's users sign in with. */
@ApiTags('couriers')
@ApiBearerAuth()
@Controller('couriers/:courierId/logins')
export class CourierAccountsController {
  constructor(private readonly accounts: CourierAccountsService) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'List the courier company’s user logins' })
  list(@Param('courierId', ParseUUIDPipe) courierId: string): Promise<CourierLoginView[]> {
    return this.accounts.listLogins(courierId);
  }

  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({
    summary: 'Create a login for a courier user; they verify their email, then set a password',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('courierId', ParseUUIDPipe) courierId: string,
    @Body() dto: CreateCourierLoginDto,
  ): Promise<CourierLoginView> {
    return this.accounts.createLogin(user, courierId, dto);
  }

  @Patch(':userId/status')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Suspend or reactivate a courier login' })
  setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('courierId', ParseUUIDPipe) courierId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetCourierLoginStatusDto,
  ): Promise<CourierLoginView> {
    return this.accounts.setLoginStatus(user, courierId, userId, dto.status);
  }

  @Patch(':userId/admin')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Grant or remove the courier admin flag on a login' })
  setCourierAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('courierId', ParseUUIDPipe) courierId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetCourierAdminDto,
  ): Promise<CourierLoginView> {
    return this.accounts.setCourierAdmin(user, courierId, userId, dto.isCourierAdmin);
  }
}
