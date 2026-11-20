import type { VariantStockSummary } from '@/modules/inventory/interfaces/variant-stock-summary.interface';

/** A place a line can be filled from: a branch, or null for store-owned stock. */
export interface AllocationCandidate {
  branchId: string | null;
  isPrimary: boolean;
  availableQuantity: number;
}

/**
 * The places that can fill `quantity`, in the order they should be tried: the main branch first,
 * then the place with the most stock, then by id so the choice is stable. Places without enough stock
 * are left out.
 */
export const rankAllocationCandidates = (
  candidates: readonly AllocationCandidate[],
  quantity: number,
): AllocationCandidate[] =>
  candidates
    .filter((candidate) => candidate.availableQuantity >= quantity)
    .sort(
      (a, b) =>
        Number(b.isPrimary) - Number(a.isPrimary) ||
        b.availableQuantity - a.availableQuantity ||
        (a.branchId ?? '').localeCompare(b.branchId ?? ''),
    );

export type StockStatus = 'out_of_stock' | 'low_stock' | 'in_stock';

/** Out when nothing is available, low at or below the threshold, otherwise in stock. */
export const stockStatusFor = (
  availableQuantity: number,
  lowStockThreshold: number,
): StockStatus => {
  if (availableQuantity <= 0) return 'out_of_stock';
  if (availableQuantity <= lowStockThreshold) return 'low_stock';
  return 'in_stock';
};

/** Adds up the stock rows of one variant. Returns null when the variant has no stock rows at all. */
export const summariseStockRows = (
  rows: readonly {
    availableQuantity: number;
    reservedQuantity: number;
    totalSoldQuantity: number;
    lowStockThreshold: number;
  }[],
): VariantStockSummary | null => {
  if (rows.length === 0) return null;
  return rows.reduce<VariantStockSummary>(
    (total, row) => ({
      availableQuantity: total.availableQuantity + row.availableQuantity,
      reservedQuantity: total.reservedQuantity + row.reservedQuantity,
      totalSoldQuantity: total.totalSoldQuantity + row.totalSoldQuantity,
      lowStockThreshold: Math.max(total.lowStockThreshold, row.lowStockThreshold),
    }),
    { availableQuantity: 0, reservedQuantity: 0, totalSoldQuantity: 0, lowStockThreshold: 0 },
  );
};
