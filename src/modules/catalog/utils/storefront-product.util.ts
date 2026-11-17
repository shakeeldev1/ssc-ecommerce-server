import { Product } from '@/modules/catalog/entities/product.entity';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';

/**
 * Public product responses keep only what a shopper needs to see stock: how many can still be
 * bought and the low-stock threshold. Sales, returns, damage and reservation counts are business
 * data and stay out of anonymous responses.
 */
export const toStorefrontProduct = (product: Product): Product => ({
  ...product,
  variants: (product.variants ?? []).map((variant) => ({
    ...variant,
    inventory: variant.inventory
      ? ({
          availableQuantity: variant.inventory.availableQuantity,
          lowStockThreshold: variant.inventory.lowStockThreshold,
        } as Inventory)
      : variant.inventory,
  })),
});
