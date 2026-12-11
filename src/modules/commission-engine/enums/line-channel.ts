/**
 * Which order-line table a vendor payable belongs to. Retail lines live in `order_items`; wholesale
 * lines live in `wholesale_order_items`. Both follow the same commission, payout and reversal rules (M5).
 */
export type VendorLineChannel = 'retail' | 'wholesale';

/** The line table holding each channel's vendor payable fields. */
export const VENDOR_LINE_TABLE: Record<VendorLineChannel, string> = {
  retail: 'order_items',
  wholesale: 'wholesale_order_items',
};

/** The vendor_payable_adjustments column that references each channel's line. */
export const VENDOR_ADJUSTMENT_COLUMN: Record<VendorLineChannel, string> = {
  retail: 'order_item_id',
  wholesale: 'wholesale_order_item_id',
};

/** The commission_ledger_lines source_type written for each channel's line. */
export const VENDOR_LINE_SOURCE: Record<VendorLineChannel, string> = {
  retail: 'order_item',
  wholesale: 'wholesale_order_item',
};

export const VENDOR_LINE_CHANNELS: VendorLineChannel[] = ['retail', 'wholesale'];
