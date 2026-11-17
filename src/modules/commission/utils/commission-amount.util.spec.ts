import { describe, expect, it } from 'vitest';
import { CommissionRuleStatus } from '@/modules/commission/enums/commission-rule-status.enum';
import { CommissionType } from '@/modules/commission/enums/commission-type.enum';
import { computeCommissionAmount } from '@/modules/commission/utils/commission-amount.util';

const rule = (overrides: Record<string, unknown> = {}) => ({
  status: CommissionRuleStatus.ACTIVE,
  type: CommissionType.PERCENTAGE,
  value: 10,
  minAmount: null,
  maxAmount: null,
  ...overrides,
});

describe('computeCommissionAmount', () => {
  it('rounds a percentage commission to currency scale', () => {
    // 10% of 33.33 is 3.333, which must be returned as 3.33.
    expect(computeCommissionAmount(rule(), 33.33)).toBe(3.33);
  });

  it('applies the cap and the floor', () => {
    expect(computeCommissionAmount(rule({ maxAmount: 5 }), 1000)).toBe(5);
    expect(computeCommissionAmount(rule({ minAmount: 20 }), 100)).toBe(20);
  });

  it('pays a fixed amount as configured', () => {
    expect(computeCommissionAmount(rule({ type: CommissionType.FIXED, value: 15.5 }), 999)).toBe(
      15.5,
    );
  });

  it('returns 0 for a zeroed rule', () => {
    expect(computeCommissionAmount(rule({ status: CommissionRuleStatus.ZEROED }), 500)).toBe(0);
  });
});
