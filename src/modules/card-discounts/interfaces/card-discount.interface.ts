import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { CardDiscountType } from '@/modules/card-discounts/enums/card-discount-type.enum';

/** The card holder that offers are evaluated for. */
export interface CardHolderEligibility {
  holderType: ExternalHolderType;
  cardNumber: string;
  cardExpiresAt: Date | null;
}

export interface CardDiscountLine {
  unitPrice: number;
  quantity: number;
  isEligible: boolean;
  /** The product's category, for offers limited to one category. */
  categoryId?: string | null;
}

/** An offer applied to an order, kept on the order for the record. */
export interface AppliedOffer {
  campaignId: string;
  name: string;
  discountType: CardDiscountType;
  /** The offer's value as the admin set it: a percentage, or PKR for a fixed offer. */
  value: number;
  /** PKR taken off the order by this offer. */
  amount: number;
}

export interface CardDiscountComputation {
  eligibility: CardHolderEligibility | null;
  /** Sum of line totals for card-discount-eligible products. */
  eligibleSubtotal: number;
  /** Total PKR off from card offers (never more than eligibleSubtotal). */
  discountAmount: number;
  appliedOffers: AppliedOffer[];
}
