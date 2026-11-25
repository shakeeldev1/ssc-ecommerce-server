import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from '@/modules/catalog/products.service';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';

const VENDOR_ID = '11111111-1111-4111-8111-111111111111';
const PRIMARY_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = '33333333-3333-4333-8333-333333333333';

describe('default stock branch', () => {
  it('returns the primary branch first, ordered primary then oldest', async () => {
    const find = vi.fn(async () => [{ id: PRIMARY_ID }, { id: OTHER_ID }]);
    const service = Object.assign(Object.create(VendorBranchesService.prototype), {
      branchesRepository: { find },
    }) as VendorBranchesService;

    await expect(service.defaultBranchIdFor(VENDOR_ID)).resolves.toBe(PRIMARY_ID);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ order: { isPrimary: 'DESC', createdAt: 'ASC' } }),
    );
  });

  it('returns null when the vendor has no branch (no branch is created)', async () => {
    const service = Object.assign(Object.create(VendorBranchesService.prototype), {
      branchesRepository: { find: vi.fn(async () => []) },
    }) as VendorBranchesService;

    await expect(service.defaultBranchIdFor(VENDOR_ID)).resolves.toBeNull();
  });

  it('stock without a branch goes to the default branch, after an ownership check', async () => {
    const assertBranchOfVendor = vi.fn(async () => ({}));
    const service = Object.assign(Object.create(ProductsService.prototype), {
      vendorBranchesService: {
        defaultBranchIdFor: vi.fn(async () => PRIMARY_ID),
        assertBranchOfVendor,
      },
    }) as unknown as { stockPlaceFor: (p: unknown, b?: string) => Promise<string | null> };

    const place = await service.stockPlaceFor({ vendorId: VENDOR_ID, id: 'p1' }, undefined);

    expect(place).toBe(PRIMARY_ID);
    expect(assertBranchOfVendor).toHaveBeenCalledWith(PRIMARY_ID, VENDOR_ID);
  });

  it('keeps the 400 when the vendor has no branch at all', async () => {
    const service = Object.assign(Object.create(ProductsService.prototype), {
      vendorBranchesService: {
        defaultBranchIdFor: vi.fn(async () => null),
        assertBranchOfVendor: vi.fn(),
      },
    }) as unknown as { stockPlaceFor: (p: unknown, b?: string) => Promise<string | null> };

    await expect(
      service.stockPlaceFor({ vendorId: VENDOR_ID, id: 'p1' }, undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
