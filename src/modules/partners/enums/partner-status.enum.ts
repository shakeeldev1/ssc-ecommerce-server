export enum PartnerStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  SUSPENDED = 'suspended',
}

/** Admin-driven status moves. Only an approved partner may record sales. */
export const ALLOWED_PARTNER_STATUS_TRANSITIONS: Readonly<
  Record<PartnerStatus, readonly PartnerStatus[]>
> = {
  [PartnerStatus.PENDING]: [PartnerStatus.APPROVED, PartnerStatus.REJECTED],
  [PartnerStatus.APPROVED]: [PartnerStatus.SUSPENDED],
  [PartnerStatus.SUSPENDED]: [PartnerStatus.APPROVED],
  [PartnerStatus.REJECTED]: [PartnerStatus.APPROVED],
};
