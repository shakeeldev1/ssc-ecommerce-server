import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CancelPartnerSaleDto } from '@/modules/partners/dto/cancel-partner-sale.dto';
import {
  ConfirmPartnerRedemptionDto,
  PartnerRedemptionDto,
} from '@/modules/partners/dto/partner-redemption.dto';
import { RedemptionQuoteView } from '@/modules/partners/interfaces/partner-redemption-view.interface';
import { PartnerTransactionView } from '@/modules/partners/interfaces/partner-views.interface';
import { PartnerRedemptionsService } from '@/modules/partners/services/partner-redemptions.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** Staff redemption: quote the discount, then confirm the sale. */
@ApiTags('partner-redemptions')
@ApiBearerAuth()
@Roles(UserRole.PARTNER)
@Controller('partner/redemptions')
export class PartnerRedemptionsController {
  constructor(private readonly redemptions: PartnerRedemptionsService) {}

  @Post('quote')
  @ApiOperation({ summary: 'Check a card and see the discount for a bill. Saves nothing.' })
  quote(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PartnerRedemptionDto,
  ): Promise<RedemptionQuoteView> {
    return this.redemptions.quote(user.id, dto);
  }

  @Post('confirm')
  @ApiOperation({
    summary: 'Record the sale. Send an idempotency key so a retry does not create a second sale.',
  })
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmPartnerRedemptionDto,
  ): Promise<PartnerTransactionView> {
    return this.redemptions.confirm(user.id, dto);
  }

  @Post(':id/cancel')
  @ApiOperation({
    summary: 'Cancel a sale with a reason (partner admin). Not possible once settled.',
  })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPartnerSaleDto,
  ): Promise<PartnerTransactionView> {
    return this.redemptions.cancelByPartner(user.id, id, dto);
  }
}
