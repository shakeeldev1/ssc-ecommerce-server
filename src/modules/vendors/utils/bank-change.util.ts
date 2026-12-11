import type { VendorBankChange, VendorBankDetails } from '@/modules/vendors/interfaces/vendor-bank-change.interface';

export type BankFieldInput = Partial<VendorBankDetails>;

/**
 * Decides what a profile edit does to the bank details (M3).
 * - `bankChanged`: the submitted bank fields differ from the live ones, so a pending change is needed.
 * - `withdrawPending`: the submitted fields match the live ones, so any pending change is no longer wanted.
 * - `proposed`: the full bank details that would apply if an admin approves.
 */
export function resolveBankChange(
  live: VendorBankDetails,
  submitted: BankFieldInput,
): { bankChanged: boolean; withdrawPending: boolean; proposed: VendorBankDetails } {
  const fields: (keyof VendorBankDetails)[] = ['bankAccountName', 'bankAccountNumber', 'bankName'];
  const provided = fields.filter((field) => submitted[field] !== undefined);
  const differs = provided.some((field) => submitted[field] !== live[field]);
  const proposed: VendorBankDetails = {
    bankAccountName: submitted.bankAccountName ?? live.bankAccountName,
    bankAccountNumber: submitted.bankAccountNumber ?? live.bankAccountNumber,
    bankName: submitted.bankName ?? live.bankName,
  };
  return {
    bankChanged: differs,
    withdrawPending: provided.length > 0 && !differs,
    proposed,
  };
}

/** A payout is blocked only while a change is awaiting a decision. */
export const isBankChangePending = (change: VendorBankChange | null | undefined): boolean =>
  change?.status === 'pending';
