import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Public } from '@/modules/auth/decorators/public.decorator';
import { CardSystemPayoutNoticeDto } from '../dto/card-system-payout-notice.dto';
import { CardSystemNoticeService, type PayoutNoticeResult } from '../services/card-system-notice.service';

/**
 * Receives paid notices from the card system. Public because the caller is a partner system; each
 * request is authenticated by its HMAC signature (design 16.3).
 */
@Controller('integrations/card-system')
export class CardSystemNoticeController {
  constructor(private readonly notices: CardSystemNoticeService) {}

  @Public()
  @Post('commission-payouts')
  @HttpCode(HttpStatus.OK)
  receive(
    @Headers('x-commission-event-id') eventId: string | undefined,
    @Headers('x-commission-event-timestamp') timestamp: string | undefined,
    @Headers('x-commission-event-signature') signature: string | undefined,
    @Body() body: CardSystemPayoutNoticeDto,
  ): Promise<PayoutNoticeResult> {
    return this.notices.receive({ eventId, timestamp, signature }, body);
  }
}
