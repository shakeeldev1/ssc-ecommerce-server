import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';

/**
 * Why a branch cannot be deactivated, or null when it can. The main branch always stays active, so a
 * vendor never loses its last active branch through a deactivation.
 */
export const deactivationBlockReason = (
  branch: { isPrimary: boolean; status: VendorBranchStatus },
  activeBranchCount: number,
): string | null => {
  if (branch.status !== VendorBranchStatus.ACTIVE) return null;
  if (branch.isPrimary) {
    return 'The main branch cannot be deactivated. Make another branch the main branch first.';
  }
  if (activeBranchCount <= 1) {
    return 'A vendor needs at least one active branch.';
  }
  return null;
};

/** Trims a branch name and collapses inner whitespace, so "Main  branch " and "Main branch" clash. */
export const normaliseBranchName = (name: string): string => name.trim().replace(/\s+/g, ' ');
