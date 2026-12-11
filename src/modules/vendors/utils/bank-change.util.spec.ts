import { describe, expect, it } from 'vitest';
import { isBankChangePending, resolveBankChange } from '@/modules/vendors/utils/bank-change.util';

const live = { bankAccountName: 'Ali Traders', bankAccountNumber: '0011223344', bankName: 'HBL' };

describe('resolveBankChange (M3)', () => {
  it('flags a change when a bank field differs from the live details', () => {
    const result = resolveBankChange(live, { bankAccountNumber: '5566778899' });
    expect(result.bankChanged).toBe(true);
    expect(result.proposed).toEqual({ ...live, bankAccountNumber: '5566778899' });
  });

  it('does nothing when the submitted bank fields match the live ones', () => {
    const result = resolveBankChange(live, { bankName: 'HBL' });
    expect(result.bankChanged).toBe(false);
    expect(result.withdrawPending).toBe(true);
  });

  it('ignores bank fields that were not sent', () => {
    const result = resolveBankChange(live, { businessName: 'x' } as never);
    expect(result.bankChanged).toBe(false);
    expect(result.withdrawPending).toBe(false);
  });
});

describe('isBankChangePending', () => {
  it('is true only while a change awaits a decision', () => {
    const base = { ...live, id: 'c1', requestedBy: 'u1', requestedAt: '2026-12-01T00:00:00Z' };
    expect(isBankChangePending({ ...base, status: 'pending' })).toBe(true);
    expect(isBankChangePending({ ...base, status: 'approved' })).toBe(false);
    expect(isBankChangePending({ ...base, status: 'rejected' })).toBe(false);
    expect(isBankChangePending(null)).toBe(false);
  });
});
