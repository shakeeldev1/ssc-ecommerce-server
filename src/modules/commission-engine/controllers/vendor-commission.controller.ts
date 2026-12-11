import { Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { VendorCommissionLinesQueryDto } from '../dto/payout-requests.dto';
import {
  VendorCommissionService,
  type PayoutRequestView,
  type VendorCommissionLineView,
  type VendorCommissionSummary,
} from '../services/vendor-commission.service';

/** The signed-in vendor's commission summary, lines and payout requests (design 16.6). */
@ApiTags('Vendor commission')
@ApiBearerAuth()
@Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
@Controller('vendor')
export class VendorCommissionController {
  constructor(private readonly vendorCommission: VendorCommissionService) {}

  @Get('commission/summary')
  @ApiOperation({ summary: 'Listed, card discount, commission, payable, requested and paid totals' })
  summary(@CurrentUser() user: AuthenticatedUser): Promise<VendorCommissionSummary> {
    return this.vendorCommission.summary(user.id);
  }

  @Get('commission/lines')
  @ApiOperation({ summary: 'Per-line commission history for the vendor' })
  lines(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: VendorCommissionLinesQueryDto,
  ): Promise<{ items: VendorCommissionLineView[]; total: number; page: number; limit: number }> {
    return this.vendorCommission.lines(user.id, query.page ?? 1, query.limit ?? 20);
  }

  @Post('payout-requests')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Request a payout of the full available balance' })
  requestPayout(@CurrentUser() user: AuthenticatedUser): Promise<PayoutRequestView> {
    return this.vendorCommission.requestPayout(user.id);
  }
}
