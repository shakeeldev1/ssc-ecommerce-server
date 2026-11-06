import { describe, expect, it } from 'vitest';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import {
  findUnpurchasableVariantIds,
  isProductPurchasable,
} from '@/modules/catalog/utils/purchasability.util';
import { VendorStatus } from '@/modules/vendors/enums/vendor-status.enum';

const platformProduct = (overrides: Partial<Product> = {}): Product =>
  ({
    isActive: true,
    approvalStatus: ProductApprovalStatus.APPROVED,
    vendorId: null,
    vendor: null,
    ...overrides,
  }) as Product;

const vendorProduct = (status: VendorStatus | null, overrides: Partial<Product> = {}): Product =>
  platformProduct({
    vendorId: 'vendor-1',
    vendor: status === null ? null : ({ status } as Product['vendor']),
    ...overrides,
  });

describe('isProductPurchasable', () => {
  it('allows an active, approved platform-owned product', () => {
    expect(isProductPurchasable(platformProduct())).toBe(true);
  });

  it('rejects pending and rejected products', () => {
    expect(
      isProductPurchasable(platformProduct({ approvalStatus: ProductApprovalStatus.PENDING })),
    ).toBe(false);
    expect(
      isProductPurchasable(platformProduct({ approvalStatus: ProductApprovalStatus.REJECTED })),
    ).toBe(false);
  });

  it('rejects inactive products', () => {
    expect(isProductPurchasable(platformProduct({ isActive: false }))).toBe(false);
  });

  it('allows a vendor product only when the vendor is approved', () => {
    expect(isProductPurchasable(vendorProduct(VendorStatus.APPROVED))).toBe(true);
    for (const status of [
      VendorStatus.PENDING,
      VendorStatus.SUSPENDED,
      VendorStatus.BLOCKED,
      VendorStatus.DEACTIVATED,
      VendorStatus.REJECTED,
    ]) {
      expect(isProductPurchasable(vendorProduct(status))).toBe(false);
    }
  });

  it('fails closed when a vendor product was loaded without its vendor', () => {
    expect(isProductPurchasable(vendorProduct(null))).toBe(false);
  });

  it('rejects a missing product', () => {
    expect(isProductPurchasable(null)).toBe(false);
    expect(isProductPurchasable(undefined)).toBe(false);
  });
});

describe('findUnpurchasableVariantIds', () => {
  const variant = (id: string, product: Product, isActive = true): ProductVariant =>
    ({ id, isActive, product }) as ProductVariant;

  it('returns only the requested variants that cannot be bought', () => {
    const variants = [
      variant('ok', platformProduct()),
      variant('pending', platformProduct({ approvalStatus: ProductApprovalStatus.PENDING })),
      variant('inactive-variant', platformProduct(), false),
      variant('suspended-vendor', vendorProduct(VendorStatus.SUSPENDED)),
    ];

    expect(
      findUnpurchasableVariantIds(variants, [
        'ok',
        'pending',
        'inactive-variant',
        'suspended-vendor',
      ]),
    ).toEqual(['pending', 'inactive-variant', 'suspended-vendor']);
  });

  it('treats a requested variant that was not found as unpurchasable', () => {
    expect(findUnpurchasableVariantIds([], ['missing'])).toEqual(['missing']);
  });
});
