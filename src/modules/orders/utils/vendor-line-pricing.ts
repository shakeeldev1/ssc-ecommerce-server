import { roundMoney } from '@/common/money/round-money';

export interface VendorLinePricingInput {
  /** The line's listed price: unit price x quantity, after the vendor's own markdown. */
  listedAmount: number;
  /** The product's vendor, or null for a platform-owned product. */
  vendorId: string | null;
  /** The vendor's declared card-holder discount for this product (0 to 100), or null. */
  cardDiscountPercent: number | null;
  /** True when the buyer has an active card for this order. */
  cardHolderPresent: boolean;
}

/**
 * The card-holder discount a vendor funds on one order line (commission design, section 16.1).
 * Only vendor products with a declared percentage give one, and only when a card is used.
 */
export function vendorCardDiscountFor(input: VendorLinePricingInput): number {
  if (!input.cardHolderPresent || !input.vendorId) return 0;
  if (!input.cardDiscountPercent || input.cardDiscountPercent <= 0) return 0;
  return roundMoney((input.listedAmount * input.cardDiscountPercent) / 100);
}

/**
 * What the vendor receives for one line: listed price, minus the vendor-funded card discount,
 * minus the commission. Never negative.
 */
export function vendorPayableFor(
  listedAmount: number,
  vendorCardDiscount: number,
  commissionAmount: number,
): number {
  return roundMoney(Math.max(0, listedAmount - vendorCardDiscount - commissionAmount));
}
