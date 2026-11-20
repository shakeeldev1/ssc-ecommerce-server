import { describe, expect, it } from 'vitest';
import { Product } from '@/modules/catalog/entities/product.entity';
import { toStorefrontProduct } from '@/modules/catalog/utils/storefront-product.util';
import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';

const row = (overrides: Record<string, unknown>) => ({
  id: 'inv-x',
  branchId: null,
  branch: null,
  availableQuantity: 0,
  reservedQuantity: 0,
  damagedQuantity: 0,
  totalSoldQuantity: 0,
  totalReturnedQuantity: 0,
  lowStockThreshold: 5,
  ...overrides,
});

const activeBranch = { id: 'b-1', isPrimary: true, status: VendorBranchStatus.ACTIVE };
const inactiveBranch = { id: 'b-2', isPrimary: false, status: VendorBranchStatus.INACTIVE };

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
        inventories: [
          row({
            id: 'inv-1',
            branchId: 'b-1',
            branch: activeBranch,
            availableQuantity: 14,
            reservedQuantity: 3,
            damagedQuantity: 1,
            totalSoldQuantity: 500,
            totalReturnedQuantity: 7,
            lowStockThreshold: 5,
          }),
          row({
            id: 'inv-2',
            branchId: 'b-2',
            branch: inactiveBranch,
            availableQuantity: 40,
            totalSoldQuantity: 9,
          }),
        ],
      },
      { id: 'var-2', sku: 'NB-2', price: 130, inventories: [] },
    ],
  }) as unknown as Product;

describe('toStorefrontProduct', () => {
  it('shows only the stock a shopper can buy, from active branches', () => {
    const shown = toStorefrontProduct(buildProduct());

    // The inactive branch's 40 units are not sellable, so they are not counted.
    expect(shown.variants[0].inventory).toEqual({ availableQuantity: 14, lowStockThreshold: 5 });
  });

  it('keeps sales, returns, damage, reservations and branch detail out of the response', () => {
    const serialised = JSON.stringify(toStorefrontProduct(buildProduct()));

    expect(serialised).not.toContain('totalSoldQuantity');
    expect(serialised).not.toContain('totalReturnedQuantity');
    expect(serialised).not.toContain('reservedQuantity');
    expect(serialised).not.toContain('damagedQuantity');
    expect(serialised).not.toContain('b-1');
    expect(serialised).not.toContain('b-2');
  });

  it('reports no stock for a variant with no stock rows', () => {
    const shown = toStorefrontProduct(buildProduct());

    expect(shown.variants[1].inventory).toBeNull();
    expect(shown.variants[1].price).toBe(130);
  });

  it('does not mutate the product it was given', () => {
    const original = buildProduct();
    toStorefrontProduct(original);

    expect(original.variants[0].inventories).toHaveLength(2);
    expect(original.variants[0].inventories[0].totalSoldQuantity).toBe(500);
  });
});
