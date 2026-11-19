import { describe, expect, it } from 'vitest';
import {
  canonicalizeDistricts,
  canonicalizeProvinces,
  isAreaLevel,
  matchingDistricts,
  matchingProvinces,
} from './area-names';

describe('area names', () => {
  it('maps a province typed in any case to its official spelling', () => {
    expect(canonicalizeProvinces(['punjab', '  SINDH '])).toEqual({
      names: ['Punjab', 'Sindh'],
      unknown: [],
    });
  });

  it('reports provinces that match nothing instead of storing them', () => {
    expect(canonicalizeProvinces(['Punjb'])).toEqual({ names: [], unknown: ['Punjb'] });
  });

  it('accepts a district only within the selected provinces', () => {
    expect(canonicalizeDistricts(['bahawalpur'], ['Punjab'])).toEqual({
      names: ['Bahawalpur'],
      unknown: [],
    });
    expect(canonicalizeDistricts(['Bahawalpur'], ['Sindh'])).toEqual({
      names: [],
      unknown: ['Bahawalpur'],
    });
  });

  it('allows any province district when no province is selected', () => {
    expect(canonicalizeDistricts(['Bahawalpur'], []).names).toEqual(['Bahawalpur']);
  });

  it('deduplicates repeated entries', () => {
    expect(canonicalizeProvinces(['Punjab', 'punjab']).names).toEqual(['Punjab']);
  });

  it('searches provinces and districts by partial name', () => {
    expect(matchingProvinces('pun')).toContain('Punjab');
    expect(matchingProvinces('pun')).not.toContain('Sindh');
    expect(matchingDistricts('bahawal', ['Punjab'])).toContain('Bahawalpur');
    expect(matchingDistricts('bahawal', ['Sindh'])).not.toContain('Bahawalpur');
  });

  it('recognises the four area levels only', () => {
    expect(isAreaLevel('district')).toBe(true);
    expect(isAreaLevel('tehsil')).toBe(false);
  });
});
