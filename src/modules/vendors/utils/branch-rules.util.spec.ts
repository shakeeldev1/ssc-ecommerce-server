import { describe, expect, it } from 'vitest';
import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';
import {
  deactivationBlockReason,
  normaliseBranchName,
} from '@/modules/vendors/utils/branch-rules.util';

const branch = (overrides: { isPrimary?: boolean; status?: VendorBranchStatus } = {}) => ({
  isPrimary: false,
  status: VendorBranchStatus.ACTIVE,
  ...overrides,
});

describe('deactivationBlockReason', () => {
  it('blocks deactivating the main branch, whatever the count', () => {
    expect(deactivationBlockReason(branch({ isPrimary: true }), 3)).toContain('main branch');
  });

  it('blocks deactivating the last active branch', () => {
    expect(deactivationBlockReason(branch(), 1)).toContain('at least one active branch');
  });

  it('allows deactivating a non-main branch while other branches stay active', () => {
    expect(deactivationBlockReason(branch(), 2)).toBeNull();
  });

  it('never blocks a branch that is already inactive', () => {
    const inactive = branch({ isPrimary: true, status: VendorBranchStatus.INACTIVE });
    expect(deactivationBlockReason(inactive, 1)).toBeNull();
  });
});

describe('normaliseBranchName', () => {
  it('trims and collapses inner whitespace so near-duplicate names clash', () => {
    expect(normaliseBranchName('  Gulberg   showroom ')).toBe('Gulberg showroom');
    expect(normaliseBranchName('Main branch')).toBe('Main branch');
  });
});
