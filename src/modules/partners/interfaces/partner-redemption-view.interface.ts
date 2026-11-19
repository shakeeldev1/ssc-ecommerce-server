export interface RedemptionOfferSummary {
  id: string;
  name: string;
  discountType: string;
  value: number;
  maxDiscountAmount: number | null;
  minBillAmount: number;
}

/** What staff see before confirming a redemption. Nothing is saved by the quote. */
export interface RedemptionQuoteView {
  cardNumber: string;
  cardholderName: string | null;
  cardStatus: string;
  expiresAt: Date | null;
  billAmount: number;
  branchId: string | null;
  offer: RedemptionOfferSummary | null;
  discountAmount: number;
  netAmount: number;
  /** Card eligibility as the card system reports it. */
  eligible: boolean;
  eligibilityReason: string | null;
  /** Set when the offer staff chose cannot be used for this bill, branch or date. */
  offerBlockReason: string | null;
  cooldownMinutesLeft: number;
  canConfirm: boolean;
  /** Why confirming is not possible yet, or null when it is possible. */
  cannotConfirmReason: string | null;
}
