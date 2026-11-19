import { createHmac, timingSafeEqual } from 'crypto';

/** Events older or further in the future than this are rejected (replay protection). */
export const MAX_EVENT_AGE_SECONDS = 300;

export interface SignedCardEvent {
  eventId: string;
  eventType: string;
  cardNumber: string;
  previousCardNumber: string | null;
  holderType: string;
  cardStatus: string;
  expiresAt: string | null;
}

/**
 * The string the card system signs. Fields are joined with "|" in this exact
 * order, and an empty value is written as an empty string. It must match
 * canonicalEventString in the card system (studentSmartCard, integration-events).
 */
export function canonicalEventString(timestamp: string, event: SignedCardEvent): string {
  return [
    timestamp,
    event.eventId,
    event.eventType,
    event.cardNumber,
    event.previousCardNumber ?? '',
    event.holderType,
    event.cardStatus,
    event.expiresAt ?? '',
  ].join('|');
}

/** True when the provided lowercase-hex signature matches, compared in constant time. */
export function isValidEventSignature(
  secret: string,
  timestamp: string,
  event: SignedCardEvent,
  providedSignature: string,
): boolean {
  const expected = createHmac('sha256', secret)
    .update(canonicalEventString(timestamp, event))
    .digest('hex');
  const provided = providedSignature.trim().toLowerCase();
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
