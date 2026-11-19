import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Public } from '@/modules/auth/decorators/public.decorator';
import { CardEventsService } from '@/modules/card-events/card-events.service';

/**
 * Receives card status events pushed by the card system. Public because the
 * caller is a partner system, not a user; each request is authenticated by its
 * signature instead (see EXTERNAL_INTEGRATION_SPEC.md).
 */
@Controller('integrations/card-events')
export class CardEventsController {
  constructor(private readonly cardEvents: CardEventsService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  receive(
    @Headers('x-card-event-id') eventId: string | undefined,
    @Headers('x-card-event-timestamp') timestamp: string | undefined,
    @Headers('x-card-event-signature') signature: string | undefined,
    @Body() body: unknown,
  ) {
    return this.cardEvents.receive({ eventId, timestamp, signature }, body);
  }
}
