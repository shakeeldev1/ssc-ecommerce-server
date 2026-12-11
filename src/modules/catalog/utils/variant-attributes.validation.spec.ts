import { describe, expect, it } from 'vitest';
import {
  canonicalAttributeName,
  canonicaliseAttributes,
  variantAttributeProblem,
} from '@/modules/catalog/utils/variant-attributes.util';

describe('canonicalAttributeName', () => {
  it('stores a list name with the list spelling, ignoring case and spacing', () => {
    expect(canonicalAttributeName('color')).toBe('Color');
    expect(canonicalAttributeName('  SIZE  ')).toBe('Size');
  });

  it('keeps a free-text name as typed, with spacing tidied', () => {
    expect(canonicalAttributeName('  Scent   Type ')).toBe('Scent Type');
  });
});

describe('variantAttributeProblem', () => {
  it('accepts names from the fixed list', () => {
    expect(variantAttributeProblem({ Color: 'Red', Size: 'M' })).toBeNull();
  });

  it('accepts an "Other" free-text name', () => {
    expect(variantAttributeProblem({ 'Scent Type': 'Lavender' })).toBeNull();
  });

  it('accepts a variant with no attributes (a single version)', () => {
    expect(variantAttributeProblem({})).toBeNull();
    expect(variantAttributeProblem(undefined)).toBeNull();
  });

  it('accepts a legacy free-text spelling such as "Colour" so existing data is not rejected', () => {
    expect(variantAttributeProblem({ Colour: 'Red' })).toBeNull();
  });

  it('rejects an empty value with a message naming the attribute', () => {
    expect(variantAttributeProblem({ Color: '   ' })).toBe('"Color" needs a value.');
  });

  it('rejects a name with characters outside letters, numbers and simple punctuation', () => {
    expect(variantAttributeProblem({ 'Size#1': 'M' })).toBe(
      'Attribute name "Size#1" can only use letters, numbers, spaces and - & / ( ).',
    );
  });

  it('rejects a name longer than 30 characters', () => {
    expect(variantAttributeProblem({ ['A'.repeat(31)]: 'x' })).toMatch(/longer than 30/);
  });

  it('rejects the same attribute listed twice, ignoring case', () => {
    expect(variantAttributeProblem({ Color: 'Red', color: 'Blue' })).toBe(
      'Attribute "Color" is listed more than once.',
    );
  });

  it('rejects more than four attributes on one variant', () => {
    const five = { A: '1', B: '2', C: '3', D: '4', E: '5' };
    expect(variantAttributeProblem(five)).toBe('A variant can have at most 4 attributes.');
  });
});

describe('canonicaliseAttributes', () => {
  it('rewrites list names to their stored spelling and trims values', () => {
    expect(canonicaliseAttributes({ ' color ': ' Red  ', size: 'M' })).toEqual({
      Color: 'Red',
      Size: 'M',
    });
  });
});
