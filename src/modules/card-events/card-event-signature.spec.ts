import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalEventString,
  isValidEventSignature,
  type SignedCardEvent,
} from './card-event-signature';

const SECRET = 'test-secret-0123456789';
const TIMESTAMP = '1798761600';

const event: SignedCardEvent = {
  eventId: '6f1c2d3e-0000-4000-8000-000000000001',
  eventType: 'card.reissued',
  cardNumber: '7727720112345678',
  previousCardNumber: '7727720198765432',
  holderType: 'individual',
  cardStatus: 'active',
  expiresAt: '2027-01-31T19:00:00.000Z',
};

const sign = (secret: string, timestamp: string, e: SignedCardEvent) =>
  createHmac('sha256', secret).update(canonicalEventString(timestamp, e)).digest('hex');

describe('card event signature', () => {
  it('accepts a correctly signed event', () => {
    expect(isValidEventSignature(SECRET, TIMESTAMP, event, sign(SECRET, TIMESTAMP, event))).toBe(
      true,
    );
  });

  it('rejects a signature made with another secret', () => {
    expect(
      isValidEventSignature(
        SECRET,
        TIMESTAMP,
        event,
        sign('other-secret-0123456789', TIMESTAMP, event),
      ),
    ).toBe(false);
  });

  it('rejects an event whose status was changed after signing', () => {
    const signature = sign(SECRET, TIMESTAMP, event);
    expect(
      isValidEventSignature(SECRET, TIMESTAMP, { ...event, cardStatus: 'suspended' }, signature),
    ).toBe(false);
  });

  it('rejects a changed timestamp', () => {
    const signature = sign(SECRET, TIMESTAMP, event);
    expect(isValidEventSignature(SECRET, '1798761601', event, signature)).toBe(false);
  });

  it('accepts an uppercase signature header', () => {
    const signature = sign(SECRET, TIMESTAMP, event).toUpperCase();
    expect(isValidEventSignature(SECRET, TIMESTAMP, event, signature)).toBe(true);
  });

  it('writes empty optional fields as empty strings, in the agreed order', () => {
    const activated: SignedCardEvent = {
      ...event,
      eventType: 'card.activated',
      previousCardNumber: null,
      expiresAt: null,
    };
    expect(canonicalEventString(TIMESTAMP, activated)).toBe(
      `${TIMESTAMP}|${activated.eventId}|card.activated|${activated.cardNumber}||individual|active|`,
    );
  });
});
