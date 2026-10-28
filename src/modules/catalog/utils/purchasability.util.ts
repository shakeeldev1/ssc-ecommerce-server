import { VendorStatus } from '@/modules/vendors/enums/vendor-status.enum';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';

/**
 * Single source of truth for whether a product may be shown or bought.
 * Fails closed: a vendor-owned product whose vendor relation was not loaded is not purchasable.
 */
export function isProductPurchasable(product: Product | null | undefined): boolean {
  if (!product || !product.isActive) return false;
  if (product.approvalStatus !== ProductApprovalStatus.APPROVED) return false;
  if (product.vendorId === null) return true;
  return product.vendor?.status === VendorStatus.APPROVED;
}

/**
 * Given variants loaded with `product` and `product.vendor`, returns the requested variant
 * IDs that cannot currently be bought. Callers must load the relations.
 */
export function findUnpurchasableVariantIds(
  variants: ProductVariant[],
  requestedIds: string[],
): string[] {
  const purchasable = new Set(
    variants
      .filter((variant) => variant.isActive && isProductPurchasable(variant.product))
      .map((variant) => variant.id),
  );
  return requestedIds.filter((id) => !purchasable.has(id));
}
