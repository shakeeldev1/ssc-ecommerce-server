import { computeSaleAmounts, sumMoney } from '@/modules/partners/utils/sale-calculation.util';

describe('computeSaleAmounts', () => {
  it('applies the discount and computes net and commission with no cap', () => {
    expect(
      computeSaleAmounts({
        billAmount: 1000,
        discountPercent: 10,
        maxDiscountAmount: null,
        commissionPercent: 5,
      }),
    ).toEqual({ discountAmount: 100, netAmount: 900, commissionAmount: 50 });
  });

  it('caps the discount at maxDiscountAmount when the percentage exceeds it', () => {
    expect(
      computeSaleAmounts({
        billAmount: 1000,
        discountPercent: 20,
        maxDiscountAmount: 150,
        commissionPercent: 5,
      }),
    ).toEqual({ discountAmount: 150, netAmount: 850, commissionAmount: 50 });
  });

  it('leaves the discount alone when the cap is above it', () => {
    expect(
      computeSaleAmounts({
        billAmount: 1000,
        discountPercent: 10,
        maxDiscountAmount: 500,
        commissionPercent: 0,
      }).discountAmount,
    ).toBe(100);
  });

  it('treats a cap equal to the discount as a no-op', () => {
    expect(
      computeSaleAmounts({
        billAmount: 1000,
        discountPercent: 10,
        maxDiscountAmount: 100,
        commissionPercent: 0,
      }).discountAmount,
    ).toBe(100);
  });

  it('rounds the discount to 2 decimals (half up)', () => {
    // 99.99 * 17% = 16.9983 -> 17.00
    const result = computeSaleAmounts({
      billAmount: 99.99,
      discountPercent: 17,
      maxDiscountAmount: null,
      commissionPercent: 0,
    });
    expect(result.discountAmount).toBe(17);
    expect(result.netAmount).toBe(82.99);
  });

  it('rounds commission to 2 decimals (half up)', () => {
    // 99.99 * 10% = 9.999 -> 10.00
    expect(
      computeSaleAmounts({
        billAmount: 99.99,
        discountPercent: 0,
        maxDiscountAmount: null,
        commissionPercent: 10,
      }).commissionAmount,
    ).toBe(10);
  });

  it('rounds a half cent up', () => {
    // 0.05 * 50% = 0.025 -> 0.03
    expect(
      computeSaleAmounts({
        billAmount: 0.05,
        discountPercent: 50,
        maxDiscountAmount: null,
        commissionPercent: 0,
      }).discountAmount,
    ).toBe(0.03);
  });

  it('handles two-decimal percentages exactly', () => {
    // 1234.56 * 12.34% = 152.344704 -> 152.34 ; 1234.56 * 7.25% = 89.5056 -> 89.51
    expect(
      computeSaleAmounts({
        billAmount: 1234.56,
        discountPercent: 12.34,
        maxDiscountAmount: null,
        commissionPercent: 7.25,
      }),
    ).toEqual({ discountAmount: 152.34, netAmount: 1082.22, commissionAmount: 89.51 });
  });

  it('computes commission on the gross bill, not on the net amount', () => {
    const result = computeSaleAmounts({
      billAmount: 1000,
      discountPercent: 50,
      maxDiscountAmount: null,
      commissionPercent: 10,
    });
    expect(result.netAmount).toBe(500);
    expect(result.commissionAmount).toBe(100);
  });

  it('gives a zero discount and a full-bill net when the discount is 0%', () => {
    expect(
      computeSaleAmounts({
        billAmount: 250.5,
        discountPercent: 0,
        maxDiscountAmount: 100,
        commissionPercent: 3,
      }),
    ).toEqual({ discountAmount: 0, netAmount: 250.5, commissionAmount: 7.52 });
  });

  it('gives a zero net on a 100% discount', () => {
    expect(
      computeSaleAmounts({
        billAmount: 80,
        discountPercent: 100,
        maxDiscountAmount: null,
        commissionPercent: 0,
      }),
    ).toEqual({ discountAmount: 80, netAmount: 0, commissionAmount: 0 });
  });

  it('keeps net + discount equal to the bill to the paisa', () => {
    const bill = 1234.57;
    const result = computeSaleAmounts({
      billAmount: bill,
      discountPercent: 33.33,
      maxDiscountAmount: null,
      commissionPercent: 0,
    });
    expect(Math.round((result.netAmount + result.discountAmount) * 100)).toBe(
      Math.round(bill * 100),
    );
  });

  it('stays exact for very large bills', () => {
    const result = computeSaleAmounts({
      billAmount: 9_999_999_999.99,
      discountPercent: 100,
      maxDiscountAmount: null,
      commissionPercent: 100,
    });
    expect(result.discountAmount).toBe(9_999_999_999.99);
    expect(result.netAmount).toBe(0);
    expect(result.commissionAmount).toBe(9_999_999_999.99);
  });
});

describe('sumMoney', () => {
  it('adds currency values without float drift', () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney([10.1, 20.2, 0.3])).toBe(30.6);
  });

  it('returns 0 for an empty list', () => {
    expect(sumMoney([])).toBe(0);
  });
});
