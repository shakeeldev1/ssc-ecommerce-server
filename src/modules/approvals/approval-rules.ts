export type ApprovalStep = 'first' | 'second';

export interface ApprovalState {
  requestedBy: string | null;
  requiresSecond: boolean;
  firstApprovedBy: string | null;
  secondApprovedBy: string | null;
}

/**
 * Which approval step the actor would fill, or a reason they cannot.
 * - The requester never approves their own item.
 * - When a second approval is required, it must come from someone other than the first approver.
 * - Nothing is approved twice.
 */
export function nextApprovalStep(
  state: ApprovalState,
  actorId: string,
): { step: ApprovalStep } | { error: string } {
  if (state.requestedBy !== null && actorId === state.requestedBy) {
    return { error: 'The person who requested this cannot approve it' };
  }
  if (state.firstApprovedBy === null) {
    return { step: 'first' };
  }
  if (!state.requiresSecond) {
    return { error: 'This has already been approved' };
  }
  if (state.secondApprovedBy !== null) {
    return { error: 'This has already been approved' };
  }
  if (actorId === state.firstApprovedBy) {
    return { error: 'A second approval must come from a different admin than the first' };
  }
  return { step: 'second' };
}

/** True once every approval the amount needs is recorded. */
export function isFullyApproved(state: ApprovalState): boolean {
  if (state.firstApprovedBy === null) return false;
  return !state.requiresSecond || state.secondApprovedBy !== null;
}

/** Amounts above the threshold need a second, different approver (M4). */
export function requiresSecondApproval(amount: number, thresholdPkr: number): boolean {
  return amount > thresholdPkr;
}
