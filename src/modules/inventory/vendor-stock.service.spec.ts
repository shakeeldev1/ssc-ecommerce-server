import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VendorStockService } from '@/modules/inventory/vendor-stock.service';

const VENDOR_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const VARIANT_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_ID = '44444444-4444-4444-8444-444444444444';

const build = (options: { variantOwned: boolean; branchOwned: boolean }) => {
  const variantsRepository = {
    findOne: vi.fn().mockResolvedValue(options.variantOwned ? { id: VARIANT_ID } : null),
  };
  const vendorsService = {
    getApprovedVendorIdForUser: vi.fn().mockResolvedValue(VENDOR_ID),
  };
  const vendorBranchesService = {
    assertBranchOfVendor: vi.fn(() =>
      options.branchOwned
        ? Promise.resolve({ id: BRANCH_ID })
        : Promise.reject(new NotFoundException('Branch not found')),
    ),
  };
  const inventoryService = {
    getOrCreateByVariantId: vi.fn().mockResolvedValue({ availableQuantity: 5 }),
    manualAdjustment: vi.fn().mockResolvedValue({ availableQuantity: 9 }),
    transferStock: vi.fn().mockResolvedValue(undefined),
    listAdjustments: vi.fn().mockResolvedValue([]),
  };
  const auditLogService = { record: vi.fn().mockResolvedValue(undefined) };
  const service = new VendorStockService(
    variantsRepository as never,
    {} as never,
    vendorsService as never,
    vendorBranchesService as never,
    inventoryService as never,
    auditLogService as never,
  );
  return { service, variantsRepository, vendorBranchesService, inventoryService };
};

describe('VendorStockService ownership', () => {
  it('scopes the variant lookup to the calling vendor’s products', async () => {
    const { service, variantsRepository, inventoryService } = build({
      variantOwned: true,
      branchOwned: true,
    });

    await service.setQuantity(USER_ID, VARIANT_ID, BRANCH_ID, { quantity: 9 });

    expect(variantsRepository.findOne).toHaveBeenCalledWith({
      where: { id: VARIANT_ID, product: { vendorId: VENDOR_ID } },
    });
    expect(inventoryService.manualAdjustment).toHaveBeenCalledWith(
      VARIANT_ID,
      BRANCH_ID,
      4,
      USER_ID,
      'Stock count updated by vendor',
    );
  });

  it('reports another vendor’s variant as not found and changes no stock', async () => {
    const { service, inventoryService } = build({ variantOwned: false, branchOwned: true });

    await expect(
      service.setQuantity(USER_ID, VARIANT_ID, BRANCH_ID, { quantity: 9 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(inventoryService.manualAdjustment).not.toHaveBeenCalled();
  });

  it('refuses a branch that is not the vendor’s, even for an owned variant', async () => {
    const { service, inventoryService } = build({ variantOwned: true, branchOwned: false });

    await expect(
      service.setQuantity(USER_ID, VARIANT_ID, BRANCH_ID, { quantity: 9 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(inventoryService.manualAdjustment).not.toHaveBeenCalled();
  });

  it('checks both branches of a transfer before moving any stock', async () => {
    const { service, vendorBranchesService, inventoryService } = build({
      variantOwned: true,
      branchOwned: true,
    });
    const FROM = '55555555-5555-4555-8555-555555555555';
    const TO = '66666666-6666-4666-8666-666666666666';

    await service.transfer(USER_ID, {
      variantId: VARIANT_ID,
      fromBranchId: FROM,
      toBranchId: TO,
      quantity: 2,
    });

    expect(vendorBranchesService.assertBranchOfVendor).toHaveBeenCalledWith(FROM, VENDOR_ID);
    expect(vendorBranchesService.assertBranchOfVendor).toHaveBeenCalledWith(TO, VENDOR_ID);
    expect(inventoryService.transferStock).toHaveBeenCalledWith(
      VARIANT_ID,
      FROM,
      TO,
      2,
      USER_ID,
      undefined,
    );
  });
});
