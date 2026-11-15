export enum PartnerSettlementStatus {
  /** Created by an admin; the partner has not yet uploaded proof of payment. */
  REQUESTED = 'requested',
  /** The partner uploaded a payment screenshot; waiting for the admin to confirm. */
  PROOF_SUBMITTED = 'proof_submitted',
  /** The admin confirmed the payment. Terminal. */
  RECEIVED = 'received',
  /** Cancelled by an admin before any proof was submitted. Releases its transactions. Terminal. */
  CANCELLED = 'cancelled',
}

export const ALLOWED_SETTLEMENT_TRANSITIONS: Readonly<
  Record<PartnerSettlementStatus, readonly PartnerSettlementStatus[]>
> = {
  [PartnerSettlementStatus.REQUESTED]: [
    PartnerSettlementStatus.PROOF_SUBMITTED,
    PartnerSettlementStatus.CANCELLED,
  ],
  [PartnerSettlementStatus.PROOF_SUBMITTED]: [PartnerSettlementStatus.RECEIVED],
  [PartnerSettlementStatus.RECEIVED]: [],
  [PartnerSettlementStatus.CANCELLED]: [],
};
