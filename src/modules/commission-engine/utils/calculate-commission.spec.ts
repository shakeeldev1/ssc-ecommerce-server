import { describe, expect, it } from 'vitest';
import { calculateCommission, type CommissionSplit } from './calculate-commission';

const BOTH = { schoolId: 'school-1', franchiseId: 'franchise-1' };
const NONE = { schoolId: null, franchiseId: null };

const percentSplit = (
  beneficiaryType: 'school' | 'franchise',
  value: number,
  beneficiaryId: string | null = null,
): CommissionSplit => ({ beneficiaryType, valueType: 'percent', value, beneficiaryId });

const fixedSplit = (
  beneficiaryType: 'school' | 'franchise',
  value: number,
  beneficiaryId: string | null = null,
): CommissionSplit => ({ beneficiaryType, valueType: 'fixed', value, beneficiaryId });

const sumLines = (lines: { amount: number }[]) =>
  Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;

describe('calculateCommission', () => {
  it('splits a percent total between school, franchise and the platform', () => {
    const result = calculateCommission({
      base: 2000,
      total: { type: 'percent', value: 3 },
      splits: [percentSplit('school', 0.5), percentSplit('franchise', 0.5)],
      resolved: BOTH,
    });

    expect(result.total).toBe(60);
    expect(result.capped).toBe(false);
    expect(result.lines).toEqual([
      { beneficiaryType: 'school', beneficiaryId: 'school-1', amount: 10 },
      { beneficiaryType: 'franchise', beneficiaryId: 'franchise-1', amount: 10 },
      { beneficiaryType: 'platform', beneficiaryId: null, amount: 40 },
    ]);
  });

  it('supports a fixed total with a percent split (mixed units)', () => {
    const result = calculateCommission({
      base: 2000,
      total: { type: 'fixed', value: 50 },
      splits: [fixedSplit('school', 20), percentSplit('franchise', 1)],
      resolved: BOTH,
    });

    expect(result.total).toBe(50);
    expect(result.lines).toEqual([
      { beneficiaryType: 'school', beneficiaryId: 'school-1', amount: 20 },
      { beneficiaryType: 'franchise', beneficiaryId: 'franchise-1', amount: 20 },
      { beneficiaryType: 'platform', beneficiaryId: null, amount: 10 },
    ]);
  });

  it('rounds each share half-up to two decimals', () => {
    const result = calculateCommission({
      base: 333.33,
      total: { type: 'percent', value: 3 },
      splits: [percentSplit('school', 1)],
      resolved: BOTH,
    });

    // total = 9.9999 -> 10.00; school = 3.3333 -> 3.33; platform = 6.67
    expect(result.total).toBe(10);
    expect(result.lines.find((l) => l.beneficiaryType === 'school')?.amount).toBe(3.33);
    expect(result.lines.find((l) => l.beneficiaryType === 'platform')?.amount).toBe(6.67);
  });

  it('gives an unresolved beneficiary share to the platform', () => {
    const result = calculateCommission({
      base: 2000,
      total: { type: 'percent', value: 3 },
      splits: [percentSplit('school', 0.5), percentSplit('franchise', 0.5)],
      resolved: { schoolId: null, franchiseId: 'franchise-1' },
    });

    expect(result.lines).toEqual([
      { beneficiaryType: 'franchise', beneficiaryId: 'franchise-1', amount: 10 },
      { beneficiaryType: 'platform', beneficiaryId: null, amount: 50 },
    ]);
  });

  it('keeps the whole commission on the platform when no beneficiary is resolved', () => {
    const result = calculateCommission({
      base: 2000,
      total: { type: 'percent', value: 3 },
      splits: [percentSplit('school', 0.5), percentSplit('franchise', 0.5)],
      resolved: NONE,
    });

    expect(result.lines).toEqual([{ beneficiaryType: 'platform', beneficiaryId: null, amount: 60 }]);
  });

  it('uses a fixed beneficiary id from the split over the resolved one', () => {
    const result = calculateCommission({
      base: 1000,
      total: { type: 'percent', value: 10 },
      splits: [percentSplit('school', 2, 'fixed-school')],
      resolved: BOTH,
    });

    expect(result.lines).toEqual([
      { beneficiaryType: 'school', beneficiaryId: 'fixed-school', amount: 20 },
      { beneficiaryType: 'platform', beneficiaryId: null, amount: 80 },
    ]);
  });

  it('scales shares down when they exceed the total (cap rule)', () => {
    const result = calculateCommission({
      base: 100,
      total: { type: 'percent', value: 3 },
      splits: [fixedSplit('school', 5), fixedSplit('franchise', 5)],
      resolved: BOTH,
    });

    expect(result.total).toBe(3);
    expect(result.capped).toBe(true);
    expect(sumLines(result.lines)).toBe(3);
    expect(result.lines.find((l) => l.beneficiaryType === 'platform')).toBeUndefined();
  });

  it('keeps the scaled shares exact after rounding (no cent lost or added)', () => {
    const result = calculateCommission({
      base: 100,
      total: { type: 'percent', value: 10 },
      splits: [fixedSplit('school', 6), fixedSplit('franchise', 6)],
      resolved: BOTH,
    });

    expect(result.capped).toBe(true);
    expect(result.total).toBe(10);
    expect(sumLines(result.lines)).toBe(10);
  });

  it('returns no lines for a zero base', () => {
    const result = calculateCommission({
      base: 0,
      total: { type: 'percent', value: 3 },
      splits: [percentSplit('school', 1)],
      resolved: BOTH,
    });

    expect(result).toEqual({ total: 0, lines: [], capped: false });
  });

  it('returns no lines when the total is zero', () => {
    const result = calculateCommission({
      base: 2000,
      total: { type: 'percent', value: 0 },
      splits: [percentSplit('school', 0)],
      resolved: BOTH,
    });

    expect(result).toEqual({ total: 0, lines: [], capped: false });
  });

  it('always makes the lines add up to the total when not capped', () => {
    const cases = [
      { base: 1999.99, total: { type: 'percent' as const, value: 7.5 }, splits: [percentSplit('school', 1.25), percentSplit('franchise', 0.75)] },
      { base: 1234.56, total: { type: 'fixed' as const, value: 80.4 }, splits: [fixedSplit('school', 10.1), percentSplit('franchise', 2.33)] },
      { base: 0.01, total: { type: 'percent' as const, value: 50 }, splits: [percentSplit('school', 50)] },
    ];
    for (const input of cases) {
      const result = calculateCommission({ ...input, resolved: BOTH });
      expect(sumLines(result.lines)).toBe(result.total);
    }
  });

  it('rejects a negative base', () => {
    expect(() =>
      calculateCommission({
        base: -1,
        total: { type: 'percent', value: 3 },
        splits: [],
        resolved: NONE,
      }),
    ).toThrow(RangeError);
  });

  it('rejects a negative total or split value', () => {
    expect(() =>
      calculateCommission({
        base: 100,
        total: { type: 'fixed', value: -1 },
        splits: [],
        resolved: NONE,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateCommission({
        base: 100,
        total: { type: 'percent', value: 3 },
        splits: [fixedSplit('school', -2)],
        resolved: BOTH,
      }),
    ).toThrow(RangeError);
  });

  it('rejects a percent above 100', () => {
    expect(() =>
      calculateCommission({
        base: 100,
        total: { type: 'percent', value: 101 },
        splits: [],
        resolved: NONE,
      }),
    ).toThrow(RangeError);
  });
});
