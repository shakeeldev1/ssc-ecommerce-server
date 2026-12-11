import { describe, expect, it } from 'vitest';
import { attributeSignature, findDuplicateAttributeVariant } from './variant-attributes.util';

describe('attributeSignature', () => {
  it('ignores key order', () => {
    expect(attributeSignature({ color: 'Red', size: 'M' })).toBe(
      attributeSignature({ size: 'M', color: 'Red' }),
    );
  });

  it('ignores case and extra spaces in keys and values', () => {
    expect(attributeSignature({ Color: '  Red ', size: 'M' })).toBe(
      attributeSignature({ color: 'red', size: 'm' }),
    );
  });

  it('treats missing attributes as the empty combination', () => {
    expect(attributeSignature(undefined)).toBe('');
    expect(attributeSignature({})).toBe('');
  });
});

describe('findDuplicateAttributeVariant', () => {
  const siblings = [
    { id: 'v1', attributes: { color: 'Red', size: 'M' } },
    { id: 'v2', attributes: { color: 'Red', size: 'L' } },
  ];

  it('finds a sibling with the same combination in a different case', () => {
    expect(findDuplicateAttributeVariant(siblings, { Color: 'RED', size: 'm' })?.id).toBe('v1');
  });

  it('returns nothing when the combination is new', () => {
    expect(findDuplicateAttributeVariant(siblings, { color: 'Blue', size: 'M' })).toBeUndefined();
  });

  it('ignores the variant being updated', () => {
    expect(
      findDuplicateAttributeVariant(siblings, { color: 'Red', size: 'M' }, 'v1'),
    ).toBeUndefined();
  });

  it('flags a second plain variant with no attributes', () => {
    expect(findDuplicateAttributeVariant([{ id: 'v1', attributes: {} }], {})?.id).toBe('v1');
  });
});
