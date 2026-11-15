import {
  ALLOWED_SETTLEMENT_TRANSITIONS,
  PartnerSettlementStatus,
} from '@/modules/partners/enums/partner-settlement-status.enum';

export const canTransitionSettlement = (
  from: PartnerSettlementStatus,
  to: PartnerSettlementStatus,
): boolean => ALLOWED_SETTLEMENT_TRANSITIONS[from].includes(to);

/** An admin may cancel only a requested settlement that has no proof of payment yet. */
export const canCancelSettlement = (settlement: {
  status: PartnerSettlementStatus;
  paymentProofPublicId: string | null;
}): boolean =>
  settlement.status === PartnerSettlementStatus.REQUESTED &&
  settlement.paymentProofPublicId === null;

/** The partner may upload proof only while the settlement is still awaiting payment. */
export const canSubmitSettlementProof = (status: PartnerSettlementStatus): boolean =>
  status === PartnerSettlementStatus.REQUESTED;
