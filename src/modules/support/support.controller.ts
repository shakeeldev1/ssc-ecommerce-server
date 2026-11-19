import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  AddSupportCommentDto,
  CreateSupportTicketDto,
} from '@/modules/support/dto/support-ticket.dto';
import { SupportService, SupportTicketView } from '@/modules/support/services/support.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

const EVERY_ROLE = Object.values(UserRole);

/** Support tickets for every signed-in user. Requesters see their own tickets; support staff see all. */
@ApiTags('support')
@ApiBearerAuth()
@Controller('support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @Roles(...EVERY_ROLE)
  @ApiOperation({ summary: 'Open a support ticket' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateSupportTicketDto,
  ): Promise<SupportTicketView> {
    return this.support.create(user, dto);
  }

  @Get('mine')
  @Roles(...EVERY_ROLE)
  @ApiOperation({ summary: 'My tickets, most recently active first' })
  listMine(@CurrentUser() user: AuthenticatedUser): Promise<SupportTicketView[]> {
    return this.support.listMine(user);
  }

  @Get(':id')
  @Roles(...EVERY_ROLE)
  @ApiOperation({ summary: 'One ticket with its replies (internal notes only for support staff)' })
  getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SupportTicketView> {
    return this.support.getTicket(user, id);
  }

  @Post(':id/comments')
  @Roles(...EVERY_ROLE)
  @ApiOperation({ summary: 'Reply on a ticket. Requesters reopen a resolved ticket by replying.' })
  comment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddSupportCommentDto,
  ): Promise<SupportTicketView> {
    return this.support.addComment(user, id, dto);
  }
}
