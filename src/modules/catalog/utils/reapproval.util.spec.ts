import { describe, expect, it } from 'vitest';
import { Product } from '@/modules/catalog/entities/product.entity';
import {
  ALLOWED_PRODUCT_APPROVAL_TRANSITIONS,
  ProductApprovalStatus,
  assertProductApprovalTransition,
} from '@/modules/catalog/enums/product-approval-status.enum';
import {
  isMaterialPriceChange,
  materialProductChanges,
} from '@/modules/catalog/utils/reapproval.util';

const product = (overrides: Partial<Product> = {}): Product =>
  ({
    name: 'Cotton Shirt',
    description: 'Soft cotton',
    categoryId: 'cat-1',
    brandId: null,
    specifications: { Material: 'Cotton' },
    isStudentDiscountEligible: false,
    ...overrides,
  }) as Product;

describe('materialProductChanges', () => {
  it('ignores stock and visibility-only updates', () => {
    expect(materialProductChanges(product(), { isActive: false })).toEqual([]);
  });

  it('reports each material field that actually changes', () => {
    expect(
      materialProductChanges(product(), { name: 'Linen Shirt', description: 'Soft cotton' }),
    ).toEqual(['name']);
  });

  it('treats an unchanged value sent back as no change, including null and object fields', () => {
    expect(
      materialProductChanges(product({ brandId: null }), {
        // The DTO types brandId as string | undefined, but clients may send null to clear it.
        brandId: null as unknown as string,
        specifications: { Material: 'Cotton' },
      }),
    ).toEqual([]);
  });

  it('flags a change to specifications', () => {
    expect(materialProductChanges(product(), { specifications: { Material: 'Linen' } })).toEqual([
      'specifications',
    ]);
  });
});

describe('isMaterialPriceChange', () => {
  it('ignores an unchanged price', () => {
    expect(isMaterialPriceChange(100, 100, 20)).toBe(false);
  });

  it('ignores a move within the threshold, in either direction', () => {
    expect(isMaterialPriceChange(100, 115, 20)).toBe(false);
    expect(isMaterialPriceChange(100, 85, 20)).toBe(false);
  });

  it('flags a move beyond the threshold, in either direction', () => {
    expect(isMaterialPriceChange(100, 121, 20)).toBe(true);
    expect(isMaterialPriceChange(100, 70, 20)).toBe(true);
  });

  it('flags any change away from a zero price', () => {
    expect(isMaterialPriceChange(0, 5, 20)).toBe(true);
  });
});

describe('product approval transitions', () => {
  it('lets an admin decide a pending product in three ways', () => {
    const targets = ALLOWED_PRODUCT_APPROVAL_TRANSITIONS[ProductApprovalStatus.PENDING];
    expect(targets).toEqual([
      ProductApprovalStatus.APPROVED,
      ProductApprovalStatus.REJECTED,
      ProductApprovalStatus.CHANGES_REQUESTED,
    ]);
  });

  it('sends rejected, changes-requested and approved products back to pending only', () => {
    for (const from of [
      ProductApprovalStatus.REJECTED,
      ProductApprovalStatus.CHANGES_REQUESTED,
      ProductApprovalStatus.APPROVED,
    ]) {
      expect(() =>
        assertProductApprovalTransition(from, ProductApprovalStatus.PENDING),
      ).not.toThrow();
    }
  });

  it('refuses an admin approving an already approved product', () => {
    expect(() =>
      assertProductApprovalTransition(
        ProductApprovalStatus.APPROVED,
        ProductApprovalStatus.APPROVED,
      ),
    ).toThrow('Cannot move a product from approved to approved');
  });

  it('refuses an approved product going straight to rejected', () => {
    expect(() =>
      assertProductApprovalTransition(
        ProductApprovalStatus.APPROVED,
        ProductApprovalStatus.REJECTED,
      ),
    ).toThrow();
  });
});
