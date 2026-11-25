/**
 * Commission vocabulary as string-literal unions, so plain literals ('percent', 'school', ...)
 * type-check everywhere, including the database rows and the API. Values match the
 * columns and API contract in docs/commission-system-design.md.
 */

export const SUBJECT_TYPES = ['partner', 'vendor'] as const;
export type CommissionSubjectType = (typeof SUBJECT_TYPES)[number];

export const VALUE_TYPES = ['percent', 'fixed'] as const;
export type CommissionValueType = (typeof VALUE_TYPES)[number];

/** Beneficiaries that can have a share in an agreement. The platform is the remainder. */
export const SPLIT_BENEFICIARY_TYPES = ['school', 'franchise'] as const;
export type SplitBeneficiaryType = (typeof SPLIT_BENEFICIARY_TYPES)[number];

/** Who a ledger line belongs to. The platform line is the remainder kept by SSC. */
export const LINE_BENEFICIARY_TYPES = ['platform', 'school', 'franchise'] as const;
export type LineBeneficiaryType = (typeof LINE_BENEFICIARY_TYPES)[number];

export const LEDGER_STATUSES = ['accrued', 'payable', 'requested', 'paid', 'reversed'] as const;
export type CommissionLedgerStatus = (typeof LEDGER_STATUSES)[number];
