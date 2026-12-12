import { describe, expect, it, vi } from 'vitest';
import { CartService } from '@/modules/cart/cart.service';
import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';

const noTiers = { find: () => Promise.resolve([]) } as never;

const line = (price: number, quantity: number) => ({
  quantity,
  productVariant: { price },
});

describe('CartService.getSummary', () => {
  it('sums line totals to currency scale without float drift', async () => {
    // 0.1 * 3 + 0.2 is 0.5000000000000001 in floating point; the cart must show 0.5.
    const service = new CartService(
      { find: () => Promise.resolve([line(0.1, 3), line(0.2, 1)]) } as never,
      {} as never,
      noTiers,
      noTiers,
    );

    const summary = await service.getSummary('user-1');

    expect(summary.subtotal).toBe(0.5);
    expect(summary.totalItems).toBe(4);
  });

  it('gives each line its sellable stock and hides branch rows and the vendor', async () => {
    const row = (available: number, status: VendorBranchStatus) => ({
      availableQuantity: available,
      reservedQuantity: 0,
      totalSoldQuantity: 0,
      lowStockThreshold: 5,
      branch: { status, isPrimary: false },
    });
    const item = {
      quantity: 2,
      productVariant: {
        price: 100,
        isActive: true,
        sku: 'S-1',
        inventories: [
          row(4, VendorBranchStatus.ACTIVE),
          row(9, VendorBranchStatus.INACTIVE),
        ],
        product: {
          isActive: true,
          approvalStatus: 'approved',
          vendorId: null,
          images: [],
          vendor: { status: 'approved', businessName: 'Hidden' },
        },
      },
    };
    const service = new CartService({ find: () => Promise.resolve([item]) } as never, {} as never, noTiers, noTiers);

    const summary = await service.getSummary('user-1');
    const [line] = summary.items;

    expect(line.productVariant.inventory?.availableQuantity).toBe(4);
    expect(line.productVariant).not.toHaveProperty('inventories');
    expect(line.productVariant.product).not.toHaveProperty('vendor.businessName');
    expect(line.isPurchasable).toBe(true);
  });

  it('marks a line unpurchasable when its variant has been deactivated', async () => {
    const item = {
      quantity: 1,
      productVariant: {
        price: 50,
        isActive: false,
        inventories: [],
        product: { isActive: true, approvalStatus: 'approved', vendorId: null, images: [] },
      },
    };
    const service = new CartService({ find: () => Promise.resolve([item]) } as never, {} as never, noTiers, noTiers);

    const summary = await service.getSummary('user-1');

    expect(summary.items[0].isPurchasable).toBe(false);
  });

  it('returns a zero subtotal for an empty cart', async () => {
    const service = new CartService({ find: () => Promise.resolve([]) } as never, {} as never, noTiers, noTiers);

    const summary = await service.getSummary('user-1');

    expect(summary.subtotal).toBe(0);
  });
});

describe('CartService.addItem stock limit', () => {
  const variant = (available: number, active = true) => ({
    id: 'v-1',
    sku: 'TS-RED-M',
    isActive: active,
    price: 100,
    attributes: { color: 'Red', size: 'M' },
    product: { name: 'Cotton Tee', isActive: true, approvalStatus: 'approved', vendorId: null, vendor: null, images: [] },
    inventories: available < 0 ? [] : [
      { availableQuantity: available, reservedQuantity: 0, totalSoldQuantity: 0, lowStockThreshold: 2, branch: { status: VendorBranchStatus.ACTIVE, isPrimary: true } },
    ],
  });

  const makeService = (found: unknown, existingQty: number | null) => {
    const cartRepo = {
      findOne: () => Promise.resolve(existingQty === null ? null : { id: 'ci-1', quantity: existingQty }),
      increment: () => Promise.resolve({}),
      save: () => Promise.resolve({}),
      create: (data: object) => data,
      find: () => Promise.resolve([]),
    };
    const variantRepo = { findOne: () => Promise.resolve(found) };
    return { service: new CartService(cartRepo as never, variantRepo as never, noTiers, noTiers), cartRepo };
  };

  it('accepts a quantity that fits the available stock', async () => {
    const { service, cartRepo } = makeService(variant(5), null);
    const increment = vi.spyOn(cartRepo, 'save');
    await service.addItem('user-1', 'v-1', 5);
    expect(increment).toHaveBeenCalled();
  });

  it('refuses a quantity above available stock, naming the product and options', async () => {
    const { service } = makeService(variant(3), null);
    await expect(service.addItem('user-1', 'v-1', 4)).rejects.toThrow(
      'Only 3 more of Cotton Tee (Red / M) can be added. 3 available in total.',
    );
  });

  it('counts what is already in the cart toward the limit', async () => {
    const { service } = makeService(variant(5), 4);
    await expect(service.addItem('user-1', 'v-1', 2)).rejects.toThrow(
      'Only 1 more of Cotton Tee (Red / M) can be added. 5 available in total.',
    );
  });

  it('says the line is full when nothing more can be added', async () => {
    const { service } = makeService(variant(2), 2);
    await expect(service.addItem('user-1', 'v-1', 1)).rejects.toThrow(
      'Cotton Tee (Red / M) is already at its maximum in your cart. Only 2 available.',
    );
  });

  it('refuses when the variant has no sellable stock rows', async () => {
    const { service } = makeService(variant(-1), null);
    await expect(service.addItem('user-1', 'v-1', 1)).rejects.toThrow('Cotton Tee (Red / M) is out of stock.');
  });
});

describe('CartService.updateItem stock limit', () => {
  const variant = (available: number) => ({
    id: 'v-1',
    sku: 'TS-RED-M',
    isActive: true,
    price: 100,
    attributes: { color: 'Red', size: 'M' },
    product: { name: 'Cotton Tee', isActive: true, approvalStatus: 'approved', vendorId: null, vendor: null, images: [] },
    inventories: [
      { availableQuantity: available, reservedQuantity: 0, totalSoldQuantity: 0, lowStockThreshold: 2, branch: { status: VendorBranchStatus.ACTIVE, isPrimary: true } },
    ],
  });

  const makeService = (existingQty: number, available: number) => {
    const cartRepo = {
      findOne: () => Promise.resolve({ id: 'ci-1', quantity: existingQty }),
      update: vi.fn(() => Promise.resolve({})),
      find: () => Promise.resolve([]),
    };
    const variantRepo = { findOne: () => Promise.resolve(variant(available)) };
    return { service: new CartService(cartRepo as never, variantRepo as never, noTiers, noTiers), cartRepo };
  };

  it('accepts an increase that fits the available stock', async () => {
    const { service, cartRepo } = makeService(2, 5);
    await service.updateItem('user-1', 'v-1', 4);
    expect(cartRepo.update).toHaveBeenCalledWith('ci-1', { quantity: 4 });
  });

  it('refuses an increase above available stock, naming the product and options', async () => {
    const { service, cartRepo } = makeService(2, 3);
    await expect(service.updateItem('user-1', 'v-1', 5)).rejects.toThrow(
      'Only 3 of Cotton Tee (Red / M) available. Lower the quantity to 3 or less.',
    );
    expect(cartRepo.update).not.toHaveBeenCalled();
  });

  it('allows a decrease even when the variant is now out of stock', async () => {
    const { service, cartRepo } = makeService(4, 0);
    await service.updateItem('user-1', 'v-1', 1);
    expect(cartRepo.update).toHaveBeenCalledWith('ci-1', { quantity: 1 });
  });

  it('refuses an increase when the variant is out of stock', async () => {
    const { service } = makeService(1, 0);
    await expect(service.updateItem('user-1', 'v-1', 2)).rejects.toThrow('Cotton Tee (Red / M) is out of stock.');
  });
});
