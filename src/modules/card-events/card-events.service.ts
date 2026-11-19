import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Configuration } from '@/config/configuration';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { SmartCardsService } from '@/modules/smart-cards/smart-cards.service';
import { ProcessedCardEvent } from '@/modules/card-events/entities/processed-card-event.entity';
import { CardStatusCorrection } from '@/modules/card-events/entities/card-status-correction.entity';
import {
  MAX_EVENT_AGE_SECONDS,
  isValidEventSignature,
  type SignedCardEvent,
} from '@/modules/card-events/card-event-signature';

const EVENT_TYPES = ['card.activated', 'card.suspended', 'card.expired', 'card.reissued'];
const CARD_STATUSES = ['active', 'suspended', 'expired'];
const HOLDER_TYPES = ['student', 'individual', 'employee'];

export interface CardEventHeaders {
  eventId?: string;
  timestamp?: string;
  signature?: string;
}

export type CardEventOutcome = 'applied' | 'duplicate' | 'ignored';

/**
 * Applies status events pushed by the card system (the issuer owns status).
 *
 * Each event is checked for a valid signature and a fresh timestamp, and
 * applied at most once (by event ID). A card SSC does not hold is acknowledged
 * and ignored, since not every issued card is activated on SSC.
 */
@Injectable()
export class CardEventsService {
  private readonly logger = new Logger(CardEventsService.name);

  constructor(
    @InjectRepository(SmartCard)
    private readonly cardsRepository: Repository<SmartCard>,
    @InjectRepository(ProcessedCardEvent)
    private readonly processedRepository: Repository<ProcessedCardEvent>,
    @InjectRepository(CardStatusCorrection)
    private readonly correctionsRepository: Repository<CardStatusCorrection>,
    private readonly smartCards: SmartCardsService,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  async receive(headers: CardEventHeaders, body: unknown): Promise<{ outcome: CardEventOutcome }> {
    const secret = this.config.get('externalEvents', { infer: true }).secret;
    if (!secret) {
      throw new ServiceUnavailableException(
        'Card status events are not configured on this system.',
      );
    }

    const event = parseEvent(body);
    const timestamp = headers.timestamp ?? '';
    const signature = headers.signature ?? '';

    if (headers.eventId !== event.eventId) {
      throw new UnauthorizedException('Event ID header does not match the event.');
    }
    const sentAt = Number(timestamp);
    if (!Number.isInteger(sentAt) || Math.abs(Date.now() / 1000 - sentAt) > MAX_EVENT_AGE_SECONDS) {
      throw new UnauthorizedException('Event timestamp is missing or outside the allowed window.');
    }
    if (!signature || !isValidEventSignature(secret, timestamp, event, signature)) {
      throw new UnauthorizedException('Invalid event signature.');
    }

    const seen = await this.processedRepository.findOne({ where: { eventId: event.eventId } });
    if (seen) {
      return { outcome: 'duplicate' };
    }

    const outcome = await this.apply(event);
    await this.processedRepository.insert({
      eventId: event.eventId,
      eventType: event.eventType,
      cardNumber: event.cardNumber,
    });
    return { outcome };
  }

  private async apply(event: SignedCardEvent): Promise<CardEventOutcome> {
    const lookup = event.previousCardNumber ?? event.cardNumber;
    let card = await this.cardsRepository.findOne({ where: { cardNumber: lookup } });
    if (!card && event.previousCardNumber) {
      card = await this.cardsRepository.findOne({ where: { cardNumber: event.cardNumber } });
    }
    if (!card) {
      return 'ignored';
    }

    if (card.cardNumber !== event.cardNumber) {
      // The issuer changed this card's number (golden number or reissue). Follow it, so
      // profile refreshes keep working.
      const clash = await this.cardsRepository.findOne({ where: { cardNumber: event.cardNumber } });
      if (clash && clash.id !== card.id) {
        this.logger.error(
          `Card ${event.cardNumber} already exists on SSC; reissue of ${card.cardNumber} not applied`,
        );
        return 'ignored';
      }
      card.cardNumber = event.cardNumber;
      await this.cardsRepository.save(card);
    }

    const previousStatus = card.status;
    const updated = await this.smartCards.applyIssuerState(card, event.cardStatus !== 'suspended', {
      issuedAt: null,
      expiresAt: event.expiresAt,
      expired: event.cardStatus === 'expired',
    });

    if (updated.status !== previousStatus) {
      await this.correctionsRepository.insert({
        cardNumber: event.cardNumber,
        oldStatus: previousStatus,
        newStatus: updated.status,
        source: 'event',
      });
    }
    return 'applied';
  }
}

/** Checks the body has the expected shape. The signature is checked separately. */
function parseEvent(body: unknown): SignedCardEvent {
  if (!body || typeof body !== 'object') {
    throw new BadRequestException('Event body must be a JSON object.');
  }
  const b = body as Record<string, unknown>;
  const text = (value: unknown, max: number): string | null =>
    typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
  const nullableText = (value: unknown, max: number): string | null | undefined =>
    value === null || value === undefined ? null : (text(value, max) ?? undefined);

  const eventId = text(b.eventId, 64);
  const eventType = text(b.eventType, 40);
  const cardNumber = text(b.cardNumber, 32);
  const previousCardNumber = nullableText(b.previousCardNumber, 32);
  const holderType = text(b.holderType, 16);
  const cardStatus = text(b.cardStatus, 16);
  const expiresAt = nullableText(b.expiresAt, 40);

  if (
    !eventId ||
    !eventType ||
    !EVENT_TYPES.includes(eventType) ||
    !cardNumber ||
    previousCardNumber === undefined ||
    !holderType ||
    !HOLDER_TYPES.includes(holderType) ||
    !cardStatus ||
    !CARD_STATUSES.includes(cardStatus) ||
    expiresAt === undefined
  ) {
    throw new BadRequestException(
      'Event body is missing a required field or has an unknown value.',
    );
  }

  if (expiresAt !== null && Number.isNaN(Date.parse(expiresAt))) {
    throw new BadRequestException('Event expiresAt is not a valid date.');
  }

  return {
    eventId,
    eventType,
    cardNumber,
    previousCardNumber,
    holderType,
    cardStatus,
    expiresAt,
  };
}
