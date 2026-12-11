import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  DefaultValuePipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { MarkRefundPaidDto, RejectRefundDto } from '@/modules/refunds/dto/refund-decisions.dto';
import { RefundListResult, RefundsService } from '@/modules/refunds/refunds.service';
import { Refund, RefundStatus } from '@/modules/returns/entities/refund.entity';

@ApiTags('admin-refunds')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin/refunds')
export class RefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Get()
  @ApiQuery({ name: 'status', enum: RefundStatus, required: false })
  @ApiOperation({ summary: 'Refund queue, newest first' })
  list(
    @Query('status', new ParseEnumPipe(RefundStatus, { optional: true })) status?: RefundStatus,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit = 20,
  ): Promise<RefundListResult> {
    return this.refundsService.list(status, Math.max(1, page), Math.min(100, Math.max(1, limit)));
  }

  @Post(':id/approve')
  @ApiOperation({ summary: 'Record this admin’s approval (a second, different admin is needed above the threshold)' })
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Refund> {
    return this.refundsService.approve(id, user.id);
  }

  @Post(':id/mark-paid')
  @ApiOperation({ summary: 'Mark a fully approved refund as paid by bank transfer' })
  markPaid(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkRefundPaidDto,
  ): Promise<Refund> {
    return this.refundsService.markPaid(id, user.id, dto);
  }

  @Post(':id/reject')
  @ApiOperation({ summary: 'Reject a refund that has not been approved yet' })
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRefundDto,
  ): Promise<Refund> {
    return this.refundsService.reject(id, user.id, dto.reason);
  }
}
