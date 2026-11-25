import { describe, expect, it } from 'vitest';
import { roundMoney } from './round-money';

describe('roundMoney', () => {
  it('rounds half up to two decimals', () => {
    expect(roundMoney(0.125)).toBe(0.13);
    expect(roundMoney(2.345)).toBe(2.35);
  });

  it('treats binary noise like 1.005 as the decimal it represents', () => {
    expect(roundMoney(1.005)).toBe(1.01);
  });

  it('rounds half away from zero for negative amounts', () => {
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(-0.125)).toBe(-0.13);
  });

  it('keeps amounts that are already exact', () => {
    expect(roundMoney(10)).toBe(10);
    expect(roundMoney(0)).toBe(0);
    expect(roundMoney(12.4)).toBe(12.4);
  });

  it('supports a custom number of decimals', () => {
    expect(roundMoney(2.5, 0)).toBe(3);
    expect(roundMoney(1.2345, 3)).toBe(1.235);
  });

  it('rejects values that are not finite numbers', () => {
    expect(() => roundMoney(Number.NaN)).toThrow(RangeError);
    expect(() => roundMoney(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
