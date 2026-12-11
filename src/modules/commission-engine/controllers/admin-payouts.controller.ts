import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import {
  ListPayoutRequestsQueryDto,
  MarkPayoutPaidDto,
  RejectPayoutRequestDto,
} from '../dto/payout-requests.dto';
import { CommissionOutboxService, type DispatchResult } from '../services/commission-outbox.service';
import { PayoutRequestsService } from '../services/payout-requests.service';
import type { PayoutRequestView } from '../services/vendor-commission.service';

/** Admin payout queue for vendors, and the commission event retry (design 5.3, 16.2, 16.6). */
@ApiTags('Admin commission payouts')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin/commission')
export class AdminPayoutsController {
  constructor(
    private readonly payouts: PayoutRequestsService,
    private readonly outbox: CommissionOutboxService,
  ) {}

  @Get('payout-requests')
  @ApiOperation({ summary: 'Payout requests, newest first (optionally by status)' })
  list(@Query() query: ListPayoutRequestsQueryDto): Promise<PayoutRequestView[]> {
    return this.payouts.list(query.status);
  }

  @Post('payout-requests/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PayoutRequestView> {
    return this.payouts.approve(id, user.id);
  }

  /** M4: the second approval for a payout above the threshold. Must be a different admin from the first. */
  @Post('payout-requests/:id/second-approve')
  @ApiOperation({ summary: 'Second approval for a payout above the threshold (a different admin)' })
  secondApprove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PayoutRequestView> {
    return this.payouts.secondApprove(id, user.id);
  }

  @Post('payout-requests/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectPayoutRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PayoutRequestView> {
    return this.payouts.reject(id, user.id, body.reason);
  }

  @Post('payout-requests/:id/mark-paid')
  @HttpCode(HttpStatus.OK)
  markPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MarkPayoutPaidDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PayoutRequestView> {
    return this.payouts.markPaid(id, user.id, body.reference, body.proofUrl ?? null);
  }

  @Post('events/retry-pending')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send commission events that were not delivered yet' })
  retryPending(): Promise<DispatchResult> {
    return this.outbox.retryPending();
  }
}
