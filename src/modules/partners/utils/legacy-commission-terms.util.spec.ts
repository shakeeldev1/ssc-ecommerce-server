import { describe, expect, it } from 'vitest';
import { canVersionAsPercent } from './legacy-commission-terms.util';

describe('canVersionAsPercent (legacy partner terms)', () => {
  it('allows a new percent version when the partner has no agreement yet', () => {
    expect(canVersionAsPercent(null)).toBe(true);
  });

  it('allows a new percent version when the current agreement is a percentage', () => {
    expect(canVersionAsPercent({ totalType: 'percent' })).toBe(true);
  });

  it('never turns a fixed-amount agreement into a percentage', () => {
    expect(canVersionAsPercent({ totalType: 'fixed' })).toBe(false);
  });
});
