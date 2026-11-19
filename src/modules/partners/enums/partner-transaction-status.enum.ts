export enum PartnerTransactionStatus {
  COMPLETED = 'completed',
  /** Cancelled by the partner owner or an admin, with a reason. Excluded from totals and settlements. */
  CANCELLED = 'cancelled',
}
