import { describe, expect, it } from 'vitest';
import {
  rankAllocationCandidates,
  stockStatusFor,
  summariseStockRows,
} from '@/modules/inventory/utils/stock-allocation.util';

const MAIN = '10000000-0000-4000-8000-000000000001';
const OTHER_A = '10000000-0000-4000-8000-000000000002';
const OTHER_B = '10000000-0000-4000-8000-000000000003';

describe('rankAllocationCandidates', () => {
  it('tries the main branch first even when another branch has more stock', () => {
    const ranked = rankAllocationCandidates(
      [
        { branchId: OTHER_A, isPrimary: false, availableQuantity: 50 },
        { branchId: MAIN, isPrimary: true, availableQuantity: 3 },
      ],
      2,
    );
    expect(ranked.map((c) => c.branchId)).toEqual([MAIN, OTHER_A]);
  });

  it('then prefers the place with the most stock', () => {
    const ranked = rankAllocationCandidates(
      [
        { branchId: OTHER_A, isPrimary: false, availableQuantity: 4 },
        { branchId: OTHER_B, isPrimary: false, availableQuantity: 9 },
      ],
      1,
    );
    expect(ranked.map((c) => c.branchId)).toEqual([OTHER_B, OTHER_A]);
  });

  it('leaves out places that cannot cover the quantity', () => {
    const ranked = rankAllocationCandidates(
      [
        { branchId: MAIN, isPrimary: true, availableQuantity: 1 },
        { branchId: OTHER_A, isPrimary: false, availableQuantity: 5 },
      ],
      2,
    );
    expect(ranked.map((c) => c.branchId)).toEqual([OTHER_A]);
  });

  it('returns nothing when no place has enough', () => {
    expect(
      rankAllocationCandidates([{ branchId: null, isPrimary: false, availableQuantity: 1 }], 2),
    ).toEqual([]);
  });

  it('keeps store-owned stock (no branch) as a place of its own', () => {
    const ranked = rankAllocationCandidates(
      [{ branchId: null, isPrimary: false, availableQuantity: 7 }],
      3,
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].branchId).toBeNull();
  });
});

describe('stockStatusFor', () => {
  it('reports out of stock at zero, low at or below the threshold, and in stock above it', () => {
    expect(stockStatusFor(0, 5)).toBe('out_of_stock');
    expect(stockStatusFor(5, 5)).toBe('low_stock');
    expect(stockStatusFor(6, 5)).toBe('in_stock');
  });
});

describe('summariseStockRows', () => {
  it('returns null when a variant has no stock rows', () => {
    expect(summariseStockRows([])).toBeNull();
  });

  it('adds counters across branches and keeps the highest threshold', () => {
    const summary = summariseStockRows([
      { availableQuantity: 4, reservedQuantity: 1, totalSoldQuantity: 10, lowStockThreshold: 5 },
      { availableQuantity: 6, reservedQuantity: 0, totalSoldQuantity: 2, lowStockThreshold: 8 },
    ]);
    expect(summary).toEqual({
      availableQuantity: 10,
      reservedQuantity: 1,
      totalSoldQuantity: 12,
      lowStockThreshold: 8,
    });
  });
});
