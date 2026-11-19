/**
 * Pure rules for partner offers and redemptions. No Nest or TypeORM here, so the same logic is
 * tested directly and used by the sale service. Money is handled in integer hundredths, as in
 * sale-calculation.util.ts, so rounding is the same everywhere.
 */

export type OfferDiscountType = 'percent' | 'fixed';
export type OfferStatus = 'active' | 'paused';

export interface OfferCandidate {
  id: string;
  name: string;
  /** Null means the offer applies at every branch of the partner. */
  branchId: string | null;
  discountType: OfferDiscountType;
  /** Percent (0 to 100) for percent offers, currency units for fixed offers. */
  value: number;
  /** Cap on a percent discount, in currency units. Null means no cap. */
  maxDiscountAmount: number | null;
  minBillAmount: number;
  validFrom: Date | null;
  validTo: Date | null;
  priority: number;
  status: OfferStatus;
}

export interface OfferContext {
  billAmount: number;
  branchId: string | null;
  now: Date;
}

export interface OfferChoice {
  offer: OfferCandidate;
  discountAmount: number;
}

const toHundredths = (value: number): bigint => BigInt(Math.round(value * 100));

const fromHundredths = (value: bigint): number => Number(value) / 100;

/** Why an offer cannot be used for this bill, or null when it can. Used to explain the choice to staff. */
export const offerBlockReason = (offer: OfferCandidate, context: OfferContext): string | null => {
  if (offer.status !== 'active') return 'This offer is paused.';
  if (offer.branchId !== null && offer.branchId !== context.branchId) {
    return 'This offer is not valid at this branch.';
  }
  if (offer.validFrom && context.now < offer.validFrom) return 'This offer has not started yet.';
  if (offer.validTo && context.now > offer.validTo) return 'This offer has expired.';
  if (context.billAmount < offer.minBillAmount) {
    return `The bill must be at least ${offer.minBillAmount.toFixed(2)} for this offer.`;
  }
  return null;
};

/**
 * Discount an offer gives on a bill, in currency units. Percent offers are capped by the maximum.
 * A fixed offer never discounts more than the bill.
 */
export const discountFor = (offer: OfferCandidate, billAmount: number): number => {
  const bill = toHundredths(billAmount);
  let discount: bigint;

  if (offer.discountType === 'percent') {
    // bill (hundredths) * percent (hundredths) / 10^4 gives the discount in hundredths, rounded half up.
    discount = (bill * toHundredths(offer.value) + 5_000n) / 10_000n;
    if (offer.maxDiscountAmount !== null) {
      const cap = toHundredths(offer.maxDiscountAmount);
      if (discount > cap) discount = cap;
    }
  } else {
    discount = toHundredths(offer.value);
    if (discount > bill) discount = bill;
  }

  return fromHundredths(discount);
};

/**
 * The offer that saves the customer most on this bill. A tie goes to the higher priority.
 * Returns null when no offer applies or none gives a discount.
 */
export const selectBestOffer = (
  offers: readonly OfferCandidate[],
  context: OfferContext,
): OfferChoice | null => {
  let best: OfferChoice | null = null;

  for (const offer of offers) {
    if (offerBlockReason(offer, context) !== null) continue;
    const discountAmount = discountFor(offer, context.billAmount);
    if (discountAmount <= 0) continue;

    const beatsCurrent =
      best === null ||
      discountAmount > best.discountAmount ||
      (discountAmount === best.discountAmount && offer.priority > best.offer.priority);
    if (beatsCurrent) best = { offer, discountAmount };
  }

  return best;
};

/**
 * Minutes left before the same card may redeem again at the same partner. Zero when it may
 * redeem now. A cooldown of zero or less turns the check off.
 */
export const cooldownMinutesLeft = (
  lastRedeemedAt: Date | null,
  now: Date,
  cooldownMinutes: number,
): number => {
  if (lastRedeemedAt === null || cooldownMinutes <= 0) return 0;
  const remainingMs = cooldownMinutes * 60_000 - (now.getTime() - lastRedeemedAt.getTime());
  return remainingMs > 0 ? Math.ceil(remainingMs / 60_000) : 0;
};
