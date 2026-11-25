import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { BulkCatalogService } from '@/modules/bulk-catalog/services/bulk-catalog.service';
import { BulkProductAction } from '@/modules/bulk-catalog/dto/bulk-catalog.dto';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const actor = { id: 'u1', email: 'a@x.com', role: UserRole.SUPER_ADMIN, permissions: [] };

type Variant = { id: string; productId: string } | null;

const build = () => {
  const products = {
    setApproval: vi.fn(async (..._args: unknown[]) => ({})),
    update: vi.fn(async (..._args: unknown[]) => ({})),
    setVariantStock: vi.fn(async (..._args: unknown[]) => ({})),
  };
  const vendors = { getApprovedVendorIdForUser: vi.fn(async (..._args: unknown[]) => 'v1') };
  const branches = { assertBranchOfVendor: vi.fn(async (..._args: unknown[]) => ({})) };
  const variantsRepository = { findOne: vi.fn(async (..._args: unknown[]): Promise<Variant> => null) };
  const service = new BulkCatalogService(
    products as never,
    vendors as never,
    branches as never,
    variantsRepository as never,
  );
  return { service, products, vendors, branches, variantsRepository };
};

describe('bulk product status (admin)', () => {
  it('reject without a reason is refused before any row changes', async () => {
    const { service, products } = build();
    await expect(
      service.setProductStatus({ ids: [ID1], action: BulkProductAction.REJECT }, actor),
    ).rejects.toThrow(BadRequestException);
    expect(products.setApproval).not.toHaveBeenCalled();
  });

  it('approves each row and reports a failing row without stopping the rest', async () => {
    const { service, products } = build();
    products.setApproval.mockImplementation(async (...args: unknown[]) => {
      if (args[0] === ID2) throw new Error('Product is not pending');
      return {};
    });
    const { results } = await service.setProductStatus(
      { ids: [ID1, ID2], action: BulkProductAction.APPROVE },
      actor,
    );
    expect(results).toEqual([
      { id: ID1, ok: true },
      { id: ID2, ok: false, error: 'Product is not pending' },
    ]);
    expect(products.setApproval).toHaveBeenCalledWith(ID1, ProductApprovalStatus.APPROVED, actor);
  });

  it('rejects with the reason and activates through the normal update path', async () => {
    const { service, products } = build();
    await service.setProductStatus(
      { ids: [ID1], action: BulkProductAction.REJECT, reason: 'Photos missing' },
      actor,
    );
    expect(products.setApproval).toHaveBeenCalledWith(ID1, ProductApprovalStatus.REJECTED, actor, 'Photos missing');

    await service.setProductStatus({ ids: [ID1], action: BulkProductAction.ACTIVATE }, actor);
    expect(products.update).toHaveBeenCalledWith(ID1, { isActive: true }, actor);
  });

  it('removes duplicate ids so one product is processed once', async () => {
    const { service, products } = build();
    await service.setProductStatus({ ids: [ID1, ID1], action: BulkProductAction.DEACTIVATE }, actor);
    expect(products.update).toHaveBeenCalledTimes(1);
  });
});

describe('bulk visibility (vendor)', () => {
  it('a row the vendor does not own fails on its own and the rest still change', async () => {
    const { service, products } = build();
    products.update.mockImplementation(async (...args: unknown[]) => {
      if (args[0] === ID2) throw new Error('You can only manage your own products');
      return {};
    });
    const vendor = { ...actor, role: UserRole.VENDOR };
    const { results } = await service.setActive({ ids: [ID1, ID2], active: false }, vendor);
    expect(results[0]).toEqual({ id: ID1, ok: true });
    expect(results[1]).toEqual({ id: ID2, ok: false, error: 'You can only manage your own products' });
  });
});

describe('bulk stock (vendor)', () => {
  it('reports an unknown SKU and sets stock on known ones through the normal stock method', async () => {
    const { service, products, variantsRepository } = build();
    variantsRepository.findOne.mockImplementation(async (...args: unknown[]): Promise<Variant> => {
      const query = args[0] as { where: { sku: string } };
      return query.where.sku === 'NB-1' ? { id: 'var1', productId: 'p1' } : null;
    });
    const vendor = { ...actor, role: UserRole.VENDOR };
    const { results } = await service.setStock(
      { rows: [{ sku: 'NB-1', quantity: 12 }, { sku: 'GHOST', quantity: 3 }] },
      vendor,
    );
    expect(results[0]).toEqual({ sku: 'NB-1', ok: true });
    expect(results[1].ok).toBe(false);
    expect(results[1].error).toContain('GHOST');
    expect(products.setVariantStock).toHaveBeenCalledWith('p1', 'var1', undefined, 12, vendor, 'Bulk stock update');
  });

  it('checks that a branch belongs to the vendor before setting stock there', async () => {
    const { service, branches, variantsRepository } = build();
    variantsRepository.findOne.mockResolvedValue({ id: 'var1', productId: 'p1' });
    const vendor = { ...actor, role: UserRole.VENDOR };
    await service.setStock(
      { rows: [{ sku: 'NB-1', branchId: ID1, quantity: 5 }] },
      vendor,
    );
    expect(branches.assertBranchOfVendor).toHaveBeenCalledWith(ID1, 'v1');
  });
});
