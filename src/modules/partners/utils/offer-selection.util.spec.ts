import { describe, expect, it } from 'vitest';
import {
  cooldownMinutesLeft,
  discountFor,
  offerBlockReason,
  selectBestOffer,
  type OfferCandidate,
} from './offer-selection.util';

const NOW = new Date('2026-11-19T10:00:00Z');

const offer = (overrides: Partial<OfferCandidate> = {}): OfferCandidate => ({
  id: 'offer-1',
  name: 'Student offer',
  branchId: null,
  discountType: 'percent',
  value: 10,
  maxDiscountAmount: null,
  minBillAmount: 0,
  validFrom: null,
  validTo: null,
  priority: 0,
  status: 'active',
  ...overrides,
});

describe('discountFor', () => {
  it('takes the percentage of the bill', () => {
    expect(discountFor(offer({ value: 10 }), 1500)).toBe(150);
  });

  it('caps a percentage discount at the maximum', () => {
    expect(discountFor(offer({ value: 50, maxDiscountAmount: 200 }), 1000)).toBe(200);
  });

  it('rounds half up to two decimals', () => {
    // 12.5% of 99.99 = 12.49875, which rounds to 12.50
    expect(discountFor(offer({ value: 12.5 }), 99.99)).toBe(12.5);
  });

  it('gives a fixed amount, never more than the bill', () => {
    expect(discountFor(offer({ discountType: 'fixed', value: 300 }), 1000)).toBe(300);
    expect(discountFor(offer({ discountType: 'fixed', value: 300 }), 120)).toBe(120);
  });
});

describe('offerBlockReason', () => {
  it('accepts an active offer inside its window with the bill above the minimum', () => {
    const candidate = offer({
      minBillAmount: 500,
      validFrom: new Date('2026-11-01T00:00:00Z'),
      validTo: new Date('2026-12-31T23:59:59Z'),
    });
    expect(offerBlockReason(candidate, { billAmount: 800, branchId: null, now: NOW })).toBeNull();
  });

  it('explains each reason an offer cannot be used', () => {
    const context = { billAmount: 800, branchId: 'branch-1', now: NOW };
    expect(offerBlockReason(offer({ status: 'paused' }), context)).toBe('This offer is paused.');
    expect(offerBlockReason(offer({ branchId: 'branch-2' }), context)).toBe(
      'This offer is not valid at this branch.',
    );
    expect(offerBlockReason(offer({ validFrom: new Date('2026-12-01T00:00:00Z') }), context)).toBe(
      'This offer has not started yet.',
    );
    expect(offerBlockReason(offer({ validTo: new Date('2026-11-01T00:00:00Z') }), context)).toBe(
      'This offer has expired.',
    );
    expect(offerBlockReason(offer({ minBillAmount: 1000 }), context)).toBe(
      'The bill must be at least 1000.00 for this offer.',
    );
  });

  it('lets a branch-specific offer apply only at that branch', () => {
    const branchOffer = offer({ branchId: 'branch-1' });
    expect(
      offerBlockReason(branchOffer, { billAmount: 500, branchId: 'branch-1', now: NOW }),
    ).toBeNull();
  });
});

describe('selectBestOffer', () => {
  it('picks the offer that saves the customer most', () => {
    const offers = [
      offer({ id: 'a', value: 10 }),
      offer({ id: 'b', discountType: 'fixed', value: 200 }),
    ];
    const choice = selectBestOffer(offers, { billAmount: 1000, branchId: null, now: NOW });
    expect(choice?.offer.id).toBe('b');
    expect(choice?.discountAmount).toBe(200);
  });

  it('breaks a tie with the higher priority', () => {
    const offers = [
      offer({ id: 'low', value: 10, priority: 1 }),
      offer({ id: 'high', value: 10, priority: 5 }),
    ];
    expect(selectBestOffer(offers, { billAmount: 1000, branchId: null, now: NOW })?.offer.id).toBe(
      'high',
    );
  });

  it('skips offers that cannot apply and returns null when none apply', () => {
    const offers = [offer({ status: 'paused' }), offer({ branchId: 'other' })];
    expect(selectBestOffer(offers, { billAmount: 1000, branchId: null, now: NOW })).toBeNull();
  });
});

describe('cooldownMinutesLeft', () => {
  it('is zero when there was no earlier redemption or the cooldown is off', () => {
    expect(cooldownMinutesLeft(null, NOW, 30)).toBe(0);
    expect(cooldownMinutesLeft(NOW, NOW, 0)).toBe(0);
  });

  it('counts the minutes left inside the window and rounds up', () => {
    const fiveMinutesAgo = new Date(NOW.getTime() - 5 * 60_000);
    expect(cooldownMinutesLeft(fiveMinutesAgo, NOW, 30)).toBe(25);
    const twentySecondsAgo = new Date(NOW.getTime() - 20_000);
    expect(cooldownMinutesLeft(twentySecondsAgo, NOW, 30)).toBe(30);
  });

  it('is zero once the window has passed', () => {
    const fortyMinutesAgo = new Date(NOW.getTime() - 40 * 60_000);
    expect(cooldownMinutesLeft(fortyMinutesAgo, NOW, 30)).toBe(0);
  });
});
