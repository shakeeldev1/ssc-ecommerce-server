import { describe, expect, it } from 'vitest';
import { Product } from '@/modules/catalog/entities/product.entity';
import { toStorefrontProduct } from '@/modules/catalog/utils/storefront-product.util';

const buildProduct = (): Product =>
  ({
    id: 'p-1',
    name: 'Notebook',
    vendorId: 'v-1',
    variants: [
      {
        id: 'var-1',
        sku: 'NB-1',
        price: 120,
        inventory: {
          id: 'inv-1',
          availableQuantity: 14,
          reservedQuantity: 3,
          damagedQuantity: 1,
          totalSoldQuantity: 500,
          totalReturnedQuantity: 7,
          lowStockThreshold: 5,
        },
      },
      { id: 'var-2', sku: 'NB-2', price: 130, inventory: null },
    ],
  }) as unknown as Product;

describe('toStorefrontProduct', () => {
  it('keeps only the stock figures a shopper needs', () => {
    const shown = toStorefrontProduct(buildProduct());

    expect(shown.variants[0].inventory).toEqual({ availableQuantity: 14, lowStockThreshold: 5 });
    const serialised = JSON.stringify(shown);
    expect(serialised).not.toContain('totalSoldQuantity');
    expect(serialised).not.toContain('totalReturnedQuantity');
    expect(serialised).not.toContain('reservedQuantity');
    expect(serialised).not.toContain('damagedQuantity');
  });

  it('leaves variants without inventory as they were', () => {
    const shown = toStorefrontProduct(buildProduct());

    expect(shown.variants[1].inventory).toBeNull();
    expect(shown.variants[1].price).toBe(130);
  });

  it('does not mutate the product it was given', () => {
    const original = buildProduct();
    toStorefrontProduct(original);

    expect(original.variants[0].inventory?.totalSoldQuantity).toBe(500);
  });
});
