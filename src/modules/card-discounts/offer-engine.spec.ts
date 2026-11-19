import { describe, expect, it } from 'vitest';
import { computeBestOffers, EngineLine, EngineOffer } from './offer-engine';
import { audienceMatches } from './card-discounts.service';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';

const offer = (overrides: Partial<EngineOffer> & { campaignId: string }): EngineOffer => ({
  name: overrides.campaignId,
  discountType: 'percent',
  value: 10,
  maxDiscountPerOrder: null,
  budgetRemaining: null,
  priority: 0,
  productScope: 'all_eligible',
  categoryId: null,
  ...overrides,
});

const line = (lineTotal: number, categoryId: string | null = null): EngineLine => ({
  lineTotal,
  categoryId,
});

describe('offer engine: percentage offers', () => {
  it('gives a percentage off every eligible line', () => {
    const result = computeBestOffers(
      [line(1000), line(500)],
      [offer({ campaignId: 'a', value: 10 })],
    );
    expect(result.discountAmount).toBe(150);
    expect(result.applied).toHaveLength(1);
    expect(result.applied[0].amount).toBe(150);
  });

  it('gives each item its own best percentage offer', () => {
    const offers = [
      offer({ campaignId: 'books', value: 20, productScope: 'category', categoryId: 'books' }),
      offer({ campaignId: 'all', value: 10 }),
    ];
    const result = computeBestOffers([line(1000, 'books'), line(100, 'pens')], offers);
    // Book: 20% (books offer) = 200. Pen: 10% (all-items offer) = 10.
    expect(result.discountAmount).toBe(210);
    const byId = Object.fromEntries(result.applied.map((a) => [a.campaignId, a.amount]));
    expect(byId).toEqual({ books: 200, all: 10 });
  });

  it('respects a category-limited offer', () => {
    const result = computeBestOffers(
      [line(1000, 'pens')],
      [offer({ campaignId: 'books', value: 50, productScope: 'category', categoryId: 'books' })],
    );
    expect(result.discountAmount).toBe(0);
    expect(result.applied).toHaveLength(0);
  });

  it('caps an offer at its per-order maximum', () => {
    const result = computeBestOffers(
      [line(1000)],
      [offer({ campaignId: 'a', value: 20, maxDiscountPerOrder: 100 })],
    );
    expect(result.discountAmount).toBe(100);
  });

  it('caps an offer at its remaining budget', () => {
    const result = computeBestOffers(
      [line(1000)],
      [offer({ campaignId: 'a', value: 20, budgetRemaining: 50 })],
    );
    expect(result.discountAmount).toBe(50);
  });

  it('breaks an exact tie by priority, so the higher priority offer is recorded', () => {
    const offers = [
      offer({ campaignId: 'low', value: 10, priority: 1 }),
      offer({ campaignId: 'high', value: 10, priority: 5 }),
    ];
    const result = computeBestOffers([line(1000)], offers);
    expect(result.discountAmount).toBe(100);
    expect(result.applied.map((a) => a.campaignId)).toEqual(['high']);
  });

  it('gives nothing when there is no eligible line', () => {
    const result = computeBestOffers([], [offer({ campaignId: 'a', value: 50 })]);
    expect(result).toEqual({ discountAmount: 0, applied: [] });
  });
});

describe('offer engine: fixed offers and the best-of rule', () => {
  it('takes a fixed amount once per order, never more than the eligible subtotal', () => {
    const result = computeBestOffers(
      [line(100), line(50)],
      [offer({ campaignId: 'fixed', discountType: 'fixed', value: 200 })],
    );
    expect(result.discountAmount).toBe(150);
  });

  it('applies the fixed offer when it saves more than the percentage offers', () => {
    const result = computeBestOffers(
      [line(1000)],
      [
        offer({ campaignId: 'pct', value: 10 }), // 100
        offer({ campaignId: 'fixed', discountType: 'fixed', value: 300 }), // 300
      ],
    );
    expect(result.discountAmount).toBe(300);
    expect(result.applied.map((a) => a.campaignId)).toEqual(['fixed']);
  });

  it('applies the percentage offers when they save more, never both', () => {
    const result = computeBestOffers(
      [line(1000)],
      [
        offer({ campaignId: 'pct', value: 30 }), // 300
        offer({ campaignId: 'fixed', discountType: 'fixed', value: 200 }), // 200
      ],
    );
    expect(result.discountAmount).toBe(300);
    expect(result.applied.map((a) => a.campaignId)).toEqual(['pct']);
  });

  it('caps a fixed offer at its per-order maximum', () => {
    const result = computeBestOffers(
      [line(1000)],
      [offer({ campaignId: 'fixed', discountType: 'fixed', value: 500, maxDiscountPerOrder: 250 })],
    );
    expect(result.discountAmount).toBe(250);
  });
});

describe('offer engine: audience', () => {
  const holder = {
    userId: 'u',
    holderType: ExternalHolderType.STUDENT,
    cardNumber: '7727010100000001',
    cardExpiresAt: new Date(),
    holderId: 'holder-1',
    province: 'Punjab',
    district: 'Lahore',
    city: 'Lahore',
    school: 'Green Valley School',
  };

  it('matches everyone when the audience is empty', () => {
    expect(audienceMatches({}, holder)).toBe(true);
  });

  it('matches by holder type', () => {
    expect(audienceMatches({ holderTypes: [ExternalHolderType.INDIVIDUAL] }, holder)).toBe(false);
    expect(audienceMatches({ holderTypes: [ExternalHolderType.STUDENT] }, holder)).toBe(true);
  });

  it('matches text fields case-insensitively, as alternatives within a field', () => {
    expect(audienceMatches({ cities: ['karachi', 'LAHORE'] }, holder)).toBe(true);
    expect(audienceMatches({ cities: ['Karachi'] }, holder)).toBe(false);
  });

  it('requires every non-empty field to match', () => {
    expect(audienceMatches({ cities: ['Lahore'], schools: ['Other School'] }, holder)).toBe(false);
    expect(audienceMatches({ cities: ['Lahore'], schools: ['Green Valley School'] }, holder)).toBe(
      true,
    );
  });

  it('matches named holders only when their ID is listed', () => {
    expect(audienceMatches({ holderIds: ['holder-1'] }, holder)).toBe(true);
    expect(audienceMatches({ holderIds: ['someone-else'] }, holder)).toBe(false);
    expect(audienceMatches({ holderIds: ['holder-1'] }, { ...holder, holderId: null })).toBe(false);
  });
});
