import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';

export interface CardEligibilityInput {
  status: SmartCardStatus;
  expiresAt: Date;
}

export interface CardEligibility {
  eligible: boolean;
  /** Why the card cannot be used at a partner. Null when it is eligible. */
  reason: string | null;
}

const ineligible = (reason: string): CardEligibility => ({ eligible: false, reason });

/**
 * A card may be used at a partner only when it is ACTIVE and has not expired. Every card type
 * (student or individual) is treated the same way.
 */
export const evaluateCardEligibility = (card: CardEligibilityInput, now: Date): CardEligibility => {
  switch (card.status) {
    case SmartCardStatus.ACTIVE:
      return card.expiresAt.getTime() > now.getTime()
        ? { eligible: true, reason: null }
        : ineligible('This card has expired');
    case SmartCardStatus.EXPIRED:
      return ineligible('This card has expired');
    case SmartCardStatus.SUSPENDED:
      return ineligible('This card is suspended');
    case SmartCardStatus.BLOCKED:
      return ineligible('This card has been reported lost and blocked');
    case SmartCardStatus.RE_ISSUED:
      return ineligible('This card has been replaced by a newer card');
    default:
      return ineligible('This card is not active');
  }
};
