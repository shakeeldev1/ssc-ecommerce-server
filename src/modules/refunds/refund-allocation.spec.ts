import { describe, expect, it } from 'vitest';
import { allocatePaidShares } from '@/modules/refunds/refund-allocation';

const sum = (shares: Map<string, number>): number =>
  Math.round([...shares.values()].reduce((total, value) => total + value, 0) * 100) / 100;

describe('allocatePaidShares', () => {
  it('splits the order total in proportion to line totals and the shares add up exactly', () => {
    const shares = allocatePaidShares(
      [
        { id: 'a', lineTotal: 100 },
        { id: 'b', lineTotal: 200 },
        { id: 'c', lineTotal: 300 },
      ],
      570,
    );
    expect(shares.get('a')).toBe(95);
    expect(shares.get('b')).toBe(190);
    expect(shares.get('c')).toBe(285);
    expect(sum(shares)).toBe(570);
  });

  it('gives the rounding remainder to the last line so the total never drifts', () => {
    const shares = allocatePaidShares(
      [
        { id: 'a', lineTotal: 1 },
        { id: 'b', lineTotal: 1 },
        { id: 'c', lineTotal: 1 },
      ],
      100,
    );
    expect(shares.get('a')).toBe(33.33);
    expect(shares.get('b')).toBe(33.33);
    expect(shares.get('c')).toBe(33.34);
    expect(sum(shares)).toBe(100);
  });

  it('accounts for discounts and tax: the paid total can be below the list total', () => {
    const shares = allocatePaidShares(
      [
        { id: 'a', lineTotal: 1000 },
        { id: 'b', lineTotal: 500 },
      ],
      1260,
    );
    expect(shares.get('a')).toBe(840);
    expect(shares.get('b')).toBe(420);
  });

  it('returns zero shares when the lines have no value, and nothing for no lines', () => {
    expect([...allocatePaidShares([{ id: 'a', lineTotal: 0 }], 0).values()]).toEqual([0]);
    expect(allocatePaidShares([], 100).size).toBe(0);
  });
});
