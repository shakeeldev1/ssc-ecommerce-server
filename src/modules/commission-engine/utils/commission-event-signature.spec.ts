import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalCommissionEventString,
  canonicalPayoutNoticeString,
  formatAmount2dp,
  hmacHex,
  isFreshTimestamp,
  isValidSignature,
  type OutboundCommissionEvent,
} from './commission-event-signature';

const event: OutboundCommissionEvent = {
  eventId: 'e-1',
  eventType: 'commission.accrued',
  beneficiaryType: 'school',
  beneficiaryId: 'sch-1',
  sourceType: 'order_item',
  sourceRef: 'item-1',
  amount: 12.5,
  occurredAt: '2026-11-24T00:00:00.000Z',
};

describe('commission event signature', () => {
  it('builds the exact canonical string from design section 16.2', () => {
    expect(canonicalCommissionEventString('1700000000', event)).toBe(
      '1700000000|e-1|commission.accrued|school|sch-1|order_item|item-1|12.50|2026-11-24T00:00:00.000Z',
    );
  });

  it('signs the canonical string with HMAC-SHA256 in lowercase hex', () => {
    const expected = createHmac('sha256', 'secret')
      .update(canonicalCommissionEventString('1700000000', event))
      .digest('hex');
    expect(hmacHex('secret', canonicalCommissionEventString('1700000000', event))).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
  });

  it('writes negative amounts with two decimals', () => {
    expect(formatAmount2dp(-3)).toBe('-3.00');
    expect(canonicalCommissionEventString('1', { ...event, amount: -0.5 })).toContain('|-0.50|');
  });

  it('builds the exact paid-notice string from design section 16.3', () => {
    expect(
      canonicalPayoutNoticeString('1700000000', {
        eventId: 'n-1',
        beneficiaryType: 'franchise',
        beneficiaryId: 'fr-9',
        amount: 100,
        paidAt: '2026-11-30T10:00:00.000Z',
      }),
    ).toBe('1700000000|n-1|franchise|fr-9|100.00|2026-11-30T10:00:00.000Z');
  });

  it('accepts only the matching signature, and rejects missing or malformed ones', () => {
    const expected = hmacHex('secret', canonicalCommissionEventString('1', event));
    expect(isValidSignature(expected, expected.toUpperCase())).toBe(true);
    expect(isValidSignature(expected, undefined)).toBe(false);
    expect(isValidSignature(expected, 'abc')).toBe(false);
    expect(isValidSignature(expected, expected.replace(/.$/, '0'))).toBe(false);
  });

  it('rejects timestamps outside the allowed skew', () => {
    const now = 1_700_000_000;
    expect(isFreshTimestamp(String(now), now)).toBe(true);
    expect(isFreshTimestamp(String(now - 299), now)).toBe(true);
    expect(isFreshTimestamp(String(now - 301), now)).toBe(false);
    expect(isFreshTimestamp(String(now + 301), now)).toBe(false);
    expect(isFreshTimestamp('abc', now)).toBe(false);
    expect(isFreshTimestamp(undefined, now)).toBe(false);
  });
});
