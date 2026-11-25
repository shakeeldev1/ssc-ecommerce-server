import { describe, expect, it } from 'vitest';
import { vendorCardDiscountFor, vendorPayableFor } from './vendor-line-pricing';

const vendorLine = { vendorId: 'v-1', cardDiscountPercent: 15, cardHolderPresent: true };

describe('vendorCardDiscountFor', () => {
  it('takes the declared percent of the listed price when a card is used (design 16.1 example)', () => {
    expect(vendorCardDiscountFor({ ...vendorLine, listedAmount: 1500 })).toBe(225);
  });

  it('gives nothing without a card', () => {
    expect(vendorCardDiscountFor({ ...vendorLine, listedAmount: 1500, cardHolderPresent: false })).toBe(0);
  });

  it('gives nothing for platform-owned products (no vendor)', () => {
    expect(
      vendorCardDiscountFor({ ...vendorLine, vendorId: null, listedAmount: 1500 }),
    ).toBe(0);
  });

  it('gives nothing when the vendor declared no discount', () => {
    expect(vendorCardDiscountFor({ ...vendorLine, cardDiscountPercent: null, listedAmount: 1500 })).toBe(0);
    expect(vendorCardDiscountFor({ ...vendorLine, cardDiscountPercent: 0, listedAmount: 1500 })).toBe(0);
  });

  it('rounds half up to two decimals', () => {
    expect(vendorCardDiscountFor({ ...vendorLine, cardDiscountPercent: 10, listedAmount: 0.25 })).toBe(0.03);
  });
});

describe('vendorPayableFor', () => {
  it('is listed price minus vendor card discount minus commission (design 16.1 example: 1,125)', () => {
    expect(vendorPayableFor(1500, 225, 150)).toBe(1125);
  });

  it('never goes below zero', () => {
    expect(vendorPayableFor(100, 0, 150)).toBe(0);
  });
});
