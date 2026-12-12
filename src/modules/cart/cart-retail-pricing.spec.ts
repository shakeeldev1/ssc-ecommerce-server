import { describe, expect, it } from 'vitest';
import { CartService } from '@/modules/cart/cart.service';

// Two options (blue and red) of one shirt, and a cap. Base price 200 for every option.
const cartLines = [
  { productVariantId: 'blue', quantity: 8, productVariant: { id: 'blue', productId: 'shirt', price: 200, inventories: [] } },
  { productVariantId: 'red', quantity: 7, productVariant: { id: 'red', productId: 'shirt', price: 200, inventories: [] } },
  { productVariantId: 'cap', quantity: 2, productVariant: { id: 'cap', productId: 'cap', price: 50, inventories: [] } },
];

const service = (productTierRows: unknown[], variantTierRows: unknown[] = []) =>
  new CartService(
    { find: () => Promise.resolve(cartLines) } as never,
    {} as never,
    { find: () => Promise.resolve(variantTierRows) } as never,
    { find: () => Promise.resolve(productTierRows) } as never,
  );

const productTiers = [
  { productId: 'shirt', minQuantity: 15, pricePerUnit: 180 },
  { productId: 'shirt', minQuantity: 50, pricePerUnit: 160 },
];

describe('CartService retail tier pricing', () => {
  it('applies the 15-unit tier to every option once the product total reaches 15', async () => {
    const summary = await service(productTiers).getSummary('user-1');

    const blue = summary.items.find((item) => item.productVariantId === 'blue');
    const red = summary.items.find((item) => item.productVariantId === 'red');
    expect(blue?.unitPrice).toBe(180);
    expect(red?.unitPrice).toBe(180);
    expect(blue?.listPrice).toBe(200);
  });

  it('keeps the base price for a product whose total is below the first tier', async () => {
    const summary = await service(productTiers).getSummary('user-1');
    const cap = summary.items.find((item) => item.productVariantId === 'cap');
    expect(cap?.unitPrice).toBe(50);
  });

  it('computes the subtotal from the tier prices', async () => {
    const summary = await service(productTiers).getSummary('user-1');
    // 15 shirts at 180 plus 2 caps at 50.
    expect(summary.subtotal).toBe(15 * 180 + 2 * 50);
  });

  it('uses an option tier over the product tier for that option only', async () => {
    const variantTiers = [{ productVariantId: 'blue', minQuantity: 15, pricePerUnit: 170 }];
    const summary = await service(productTiers, variantTiers).getSummary('user-1');
    expect(summary.items.find((item) => item.productVariantId === 'blue')?.unitPrice).toBe(170);
    expect(summary.items.find((item) => item.productVariantId === 'red')?.unitPrice).toBe(180);
  });
});
