import { describe, expect, it } from 'vitest';
import {
  amountForReturn,
  isFullyReturned,
  returnableUnits,
  shareForUnits,
} from './partial-return.util';

describe('partial return amounts', () => {
  it('refunds the paid amount in proportion to the units returned', () => {
    // A line of 3 units paid Rs 900: one unit back is Rs 300.
    expect(shareForUnits(900, 1, 3)).toBe(300);
    expect(shareForUnits(900, 2, 3)).toBe(600);
  });

  it('gives the rounding remainder to the final return, so the returns add up exactly', () => {
    // Rs 100.00 over 3 units: 33.33 + 33.33 + 33.34 = 100.00.
    const first = amountForReturn({ total: 100, alreadyReleased: 0, units: 1, lineUnits: 3, returnedUnitsBefore: 0 });
    const second = amountForReturn({ total: 100, alreadyReleased: first, units: 1, lineUnits: 3, returnedUnitsBefore: 1 });
    const third = amountForReturn({ total: 100, alreadyReleased: first + second, units: 1, lineUnits: 3, returnedUnitsBefore: 2 });
    expect(first).toBe(33.33);
    expect(second).toBe(33.33);
    expect(third).toBe(33.34);
    expect(Number((first + second + third).toFixed(2))).toBe(100);
  });

  it('never releases more than what is left on the line', () => {
    const amount = amountForReturn({ total: 10, alreadyReleased: 9.99, units: 1, lineUnits: 2, returnedUnitsBefore: 0 });
    expect(amount).toBe(0.01);
  });

  it('rejects impossible unit counts', () => {
    expect(() => shareForUnits(100, 0, 3)).toThrow(RangeError);
    expect(() => shareForUnits(100, 4, 3)).toThrow(RangeError);
    expect(() => shareForUnits(100, 1, 0)).toThrow(RangeError);
  });
});

describe('vendor payable reversal fraction', () => {
  it('reverses one unit of an Rs 870 payable on a 3-unit line as Rs 290, then the rest', () => {
    const first = amountForReturn({ total: 870, alreadyReleased: 0, units: 1, lineUnits: 3, returnedUnitsBefore: 0 });
    const second = amountForReturn({ total: 870, alreadyReleased: first, units: 2, lineUnits: 3, returnedUnitsBefore: 1 });
    expect(first).toBe(290);
    expect(second).toBe(580);
    expect(first + second).toBe(870);
  });
});

describe('returned quantity cap', () => {
  it('leaves only the units that are not yet returned or pending', () => {
    expect(returnableUnits(3, 0)).toBe(3);
    expect(returnableUnits(3, 2)).toBe(1);
    expect(returnableUnits(3, 3)).toBe(0);
    expect(returnableUnits(3, 5)).toBe(0);
  });
});

describe('order status transition', () => {
  it('is not fully returned while any line still has units out', () => {
    expect(
      isFullyReturned([
        { quantity: 2, returnedUnits: 2 },
        { quantity: 1, returnedUnits: 0 },
      ]),
    ).toBe(false);
  });

  it('is fully returned only when every unit of every line is approved', () => {
    expect(
      isFullyReturned([
        { quantity: 2, returnedUnits: 2 },
        { quantity: 1, returnedUnits: 1 },
      ]),
    ).toBe(true);
  });

  it('is never fully returned for an order with no lines', () => {
    expect(isFullyReturned([])).toBe(false);
  });
});
