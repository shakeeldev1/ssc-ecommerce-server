/** Stock of one variant across every place that can sell it, as shown to shoppers and in admin lists. */
export interface VariantStockSummary {
  /** Sum of available stock across the variant's active stock rows. */
  availableQuantity: number;
  reservedQuantity: number;
  totalSoldQuantity: number;
  /** The most cautious (highest) threshold among the active rows, so one low branch still shows. */
  lowStockThreshold: number;
}
