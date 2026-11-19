/** Lifecycle of an admin-run discount offer. Only `active` offers can apply. */
export enum DiscountCampaignStatus {
  ACTIVE = 'active',
  PAUSED = 'paused',
  ENDED = 'ended',
}
