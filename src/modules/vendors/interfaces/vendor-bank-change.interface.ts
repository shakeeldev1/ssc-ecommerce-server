/** The three fields that decide where a vendor's money is sent. */
export interface VendorBankDetails {
  bankAccountName: string;
  bankAccountNumber: string;
  bankName: string;
}

/**
 * A bank detail change waiting for an admin (M3). Stored as JSON on the vendor. Only one change is
 * kept per vendor: a new submission replaces it. The live bank fields are unchanged until approval.
 * `status` stays on the record after a decision so admins can see what happened to the latest change.
 */
export interface VendorBankChange extends VendorBankDetails {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  requestedAt: string;
  decidedBy?: string | null;
  decidedAt?: string | null;
  rejectionReason?: string | null;
}
