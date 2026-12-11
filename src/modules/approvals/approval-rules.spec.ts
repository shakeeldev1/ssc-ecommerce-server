import { describe, expect, it } from 'vitest';
import {
  isFullyApproved,
  nextApprovalStep,
  requiresSecondApproval,
} from '@/modules/approvals/approval-rules';

const base = {
  requestedBy: 'requester',
  requiresSecond: false,
  firstApprovedBy: null,
  secondApprovedBy: null,
};

describe('nextApprovalStep', () => {
  it('lets a different admin give the first approval', () => {
    expect(nextApprovalStep(base, 'admin-1')).toEqual({ step: 'first' });
  });

  it('never lets the requester approve their own item', () => {
    expect(nextApprovalStep(base, 'requester')).toEqual({
      error: 'The person who requested this cannot approve it',
    });
  });

  it('finishes a single-approval item on the first approval', () => {
    const afterFirst = { ...base, firstApprovedBy: 'admin-1' };
    expect(nextApprovalStep(afterFirst, 'admin-2')).toEqual({
      error: 'This has already been approved',
    });
  });

  it('requires a second, different admin when two approvals are needed', () => {
    const afterFirst = { ...base, requiresSecond: true, firstApprovedBy: 'admin-1' };
    expect(nextApprovalStep(afterFirst, 'admin-1')).toEqual({
      error: 'A second approval must come from a different admin than the first',
    });
    expect(nextApprovalStep(afterFirst, 'admin-2')).toEqual({ step: 'second' });
  });

  it('refuses a second approval once both are recorded', () => {
    const done = { ...base, requiresSecond: true, firstApprovedBy: 'admin-1', secondApprovedBy: 'admin-2' };
    expect(nextApprovalStep(done, 'admin-3')).toEqual({ error: 'This has already been approved' });
  });
});

describe('isFullyApproved', () => {
  it('is false until the first approval, and needs the second when required', () => {
    expect(isFullyApproved(base)).toBe(false);
    expect(isFullyApproved({ ...base, firstApprovedBy: 'admin-1' })).toBe(true);
    expect(isFullyApproved({ ...base, requiresSecond: true, firstApprovedBy: 'admin-1' })).toBe(false);
    expect(
      isFullyApproved({ ...base, requiresSecond: true, firstApprovedBy: 'admin-1', secondApprovedBy: 'admin-2' }),
    ).toBe(true);
  });
});

describe('requiresSecondApproval', () => {
  it('applies above the threshold only (M4: amounts over Rs 50,000)', () => {
    expect(requiresSecondApproval(50000, 50000)).toBe(false);
    expect(requiresSecondApproval(50000.01, 50000)).toBe(true);
    expect(requiresSecondApproval(1200, 50000)).toBe(false);
  });
});
