import { describe, expect, it } from 'vitest';
import {
  canEditDirectly,
  diffProductChanges,
  normalizeFieldValue,
  requestedFields,
  toColumnValues,
} from './product-change-request.util';

const current = {
  name: 'Classic Cotton T-Shirt',
  description: 'Soft and breathable',
  categoryId: 'cat-1',
  brandId: null,
  isStudentDiscountEligible: false,
};

describe('product change request rules', () => {
  it('lists only the fields the request sets, in a stable order', () => {
    expect(requestedFields({ description: 'New', name: undefined, brandId: null })).toEqual([
      'description',
      'brandId',
    ]);
  });

  it('treats blank text and null as the same empty value', () => {
    expect(normalizeFieldValue('   ')).toBeNull();
    expect(normalizeFieldValue('  Cotton  ')).toBe('Cotton');
    expect(normalizeFieldValue(false)).toBe(false);
  });

  it('shows before and after only for fields that really change', () => {
    const diffs = diffProductChanges(current, {
      name: 'Classic Cotton T-Shirt', // same value, ignored
      description: 'Soft, breathable and washable',
      isStudentDiscountEligible: true,
    });
    expect(diffs).toEqual([
      {
        field: 'description',
        from: 'Soft and breathable',
        to: 'Soft, breathable and washable',
      },
      { field: 'isStudentDiscountEligible', from: false, to: true },
    ]);
  });

  it('finds no difference when the request repeats the current values', () => {
    expect(diffProductChanges(current, { description: '  Soft and breathable ' })).toEqual([]);
    expect(diffProductChanges(current, { brandId: null })).toEqual([]);
  });

  it('writes only the requested fields, trimmed, when a request is accepted', () => {
    expect(
      toColumnValues({ name: '  New name  ', description: '  ', categoryId: 'cat-2' }),
    ).toEqual({
      name: 'New name',
      description: null,
      categoryId: 'cat-2',
    });
  });

  it('lets only the owning vendor edit a vendor product directly, and never an admin', () => {
    expect(canEditDirectly(null, true)).toBe(true); // platform product, admin edits it
    expect(canEditDirectly(null, false)).toBe(true);
    expect(canEditDirectly('vendor-1', false)).toBe(true); // the vendor edits their own product
    expect(canEditDirectly('vendor-1', true)).toBe(false); // admin must send a change request
  });
});
