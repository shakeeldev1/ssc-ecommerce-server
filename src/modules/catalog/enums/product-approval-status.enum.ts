import { BadRequestException } from '@nestjs/common';

/** Admin moderation gate for a product before it can appear on the storefront. */
export enum ProductApprovalStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  /** Admin asked the vendor to fix something; the vendor resubmits with the same product. */
  CHANGES_REQUESTED = 'changes_requested',
  /** Being set up in the wizard. Not visible to admins as a review item and not on the store. */
  DRAFT = 'draft',
}

/**
 * Who may move a product between states:
 * - the owner submits a DRAFT (vendors -> PENDING; a store manager's product goes straight to APPROVED)
 * - admins decide PENDING -> APPROVED / REJECTED / CHANGES_REQUESTED
 * - vendors send REJECTED / CHANGES_REQUESTED back to PENDING (resubmit)
 * - a material edit by a vendor sends APPROVED back to PENDING (reapproval)
 */
export const ALLOWED_PRODUCT_APPROVAL_TRANSITIONS: Readonly<
  Record<ProductApprovalStatus, readonly ProductApprovalStatus[]>
> = {
  [ProductApprovalStatus.DRAFT]: [ProductApprovalStatus.PENDING, ProductApprovalStatus.APPROVED],
  [ProductApprovalStatus.PENDING]: [
    ProductApprovalStatus.APPROVED,
    ProductApprovalStatus.REJECTED,
    ProductApprovalStatus.CHANGES_REQUESTED,
  ],
  [ProductApprovalStatus.APPROVED]: [ProductApprovalStatus.PENDING],
  [ProductApprovalStatus.REJECTED]: [ProductApprovalStatus.PENDING],
  [ProductApprovalStatus.CHANGES_REQUESTED]: [ProductApprovalStatus.PENDING],
};

export function assertProductApprovalTransition(
  from: ProductApprovalStatus,
  to: ProductApprovalStatus,
): void {
  if (!ALLOWED_PRODUCT_APPROVAL_TRANSITIONS[from].includes(to)) {
    throw new BadRequestException(`Cannot move a product from ${from} to ${to}`);
  }
}
