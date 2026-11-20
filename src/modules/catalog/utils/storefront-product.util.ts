import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { isPlaceActive } from '@/modules/inventory/inventory.service';
import { summariseStockRows } from '@/modules/inventory/utils/stock-allocation.util';

/** Stock rows that can be sold right now: store rows and rows of active branches. */
const sellableRows = (variant: ProductVariant): Inventory[] =>
  (variant.inventories ?? []).filter((row) => isPlaceActive(row.branch));

/**
 * Sets `inventory` on every variant to the stock across its sellable places. Used by every
 * response that shows a product's stock. The per-branch rows stay on `inventories`.
 */
export const withStockSummary = <T extends Product>(product: T): T => ({
  ...product,
  variants: (product.variants ?? []).map((variant) => ({
    ...variant,
    inventory: summariseStockRows(sellableRows(variant)),
  })),
});

/**
 * Public product responses keep only what a shopper needs to see stock: how many can still be
 * bought and the low-stock threshold. Sales, returns, damage, reservation counts and the branch
 * breakdown are business data and stay out of anonymous responses.
 */
export const toStorefrontProduct = (product: Product): Product => {
  const summarised = withStockSummary(product);
  return {
    ...summarised,
    variants: summarised.variants.map((variant) => ({
      ...variant,
      inventories: [],
      inventory: variant.inventory
        ? ({
            availableQuantity: variant.inventory.availableQuantity,
            lowStockThreshold: variant.inventory.lowStockThreshold,
          } as ProductVariant['inventory'])
        : variant.inventory,
    })),
  };
};
