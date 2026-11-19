/** Lifecycle of an admin's request to change a vendor's product. Only one request may be pending per product. */
export enum ProductChangeRequestStatus {
  /** Waiting for the vendor to accept or reject. */
  PENDING = 'pending',
  /** The vendor accepted and the changes were applied to the product. */
  ACCEPTED = 'accepted',
  /** The vendor rejected the changes, with a reason. */
  REJECTED = 'rejected',
  /** The admin cancelled the request before the vendor answered. */
  WITHDRAWN = 'withdrawn',
}
