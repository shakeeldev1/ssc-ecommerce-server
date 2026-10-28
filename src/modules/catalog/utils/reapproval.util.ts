import { UpdateProductDto } from '@/modules/catalog/dto/update-product.dto';
import { Product } from '@/modules/catalog/entities/product.entity';

/**
 * Product fields a shopper or the compliance team relies on. A vendor changing one of these on
 * an approved product sends it back for review. Stock, visibility (`isActive`) and wholesale
 * settings are not listed, so routine edits do not force reapproval.
 */
const MATERIAL_PRODUCT_FIELDS = [
  'name',
  'description',
  'categoryId',
  'brandId',
  'specifications',
  'isStudentDiscountEligible',
] as const satisfies readonly (keyof UpdateProductDto & keyof Product)[];

const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The material fields this update actually changes. Empty means no reapproval is needed. */
export function materialProductChanges(product: Product, dto: UpdateProductDto): string[] {
  return MATERIAL_PRODUCT_FIELDS.filter(
    (field) => dto[field] !== undefined && !sameValue(dto[field], product[field]),
  );
}

/**
 * A price move larger than `thresholdPercent` (either direction) is material. Any change away from
 * a zero price is material, since there is no baseline to compare against.
 */
export function isMaterialPriceChange(
  previous: number,
  next: number,
  thresholdPercent: number,
): boolean {
  if (previous === next) {
    return false;
  }
  if (previous <= 0) {
    return true;
  }
  return (Math.abs(next - previous) / previous) * 100 > thresholdPercent;
}
