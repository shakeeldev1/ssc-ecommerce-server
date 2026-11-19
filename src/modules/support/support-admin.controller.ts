import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  ListSupportTicketsQueryDto,
  UpdateSupportTicketDto,
} from '@/modules/support/dto/support-ticket.dto';
import { SupportService, SupportTicketView } from '@/modules/support/services/support.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** The support queue. Staff must hold the support permission; the service checks it on every call. */
@ApiTags('admin-support')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.STAFF)
@Controller('admin/support/tickets')
export class SupportAdminController {
  constructor(private readonly support: SupportService) {}

  @Get()
  @ApiOperation({ summary: 'Support queue: filter by status, priority, category or assignee' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListSupportTicketsQueryDto,
  ): Promise<PaginatedResult<SupportTicketView>> {
    return this.support.listForStaff(user, query);
  }

  @Get('agents')
  @ApiOperation({ summary: 'Support staff who can be assigned tickets' })
  agents(@CurrentUser() user: AuthenticatedUser): Promise<{ id: string; name: string }[]> {
    return this.support.listAgents(user);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change status, priority or assignee of a ticket' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupportTicketDto,
  ): Promise<SupportTicketView> {
    return this.support.updateByStaff(user, id, dto);
  }
}
