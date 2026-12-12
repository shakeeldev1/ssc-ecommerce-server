import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from '@/modules/catalog/products.service';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import type { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';

// Scale reads (S1): the vendor's own product list is scoped to the signed-in vendor, the admin
// counts come from SQL, and min_price is recomputed from active variants.

const buildService = (overrides: { findAndCount?: unknown; query?: unknown; vendorId?: string } = {}) => {
  const productsRepository = {
    findAndCount: vi.fn(async () => overrides.findAndCount ?? [[], 0]),
    query: vi.fn(async () => overrides.query ?? []),
  };
  const vendorsService = {
    getApprovedVendorIdForUser: vi.fn(async () => overrides.vendorId ?? 'vendor-1'),
  };
  // Quantity-tier lookups (loadPriceTiersFor) read through the data source; no tiers are set here.
  const dataSource = { getRepository: () => ({ find: vi.fn(async () => []) }) };
  const service = new ProductsService(
    productsRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    vendorsService as never,
    {} as never,
    {} as never,
    dataSource as never,
    {} as never,
    {} as never,
  );
  return { service, productsRepository, vendorsService };
};

const vendorActor = { id: 'user-9', role: UserRole.VENDOR, permissions: [] } as unknown as AuthenticatedUser;

describe('vendor product list (listMine)', () => {
  it('returns only the signed-in vendor products, paged', async () => {
    const { service, productsRepository, vendorsService } = buildService({
      findAndCount: [[{ id: 'p1', variants: [], images: [] }], 41],
      vendorId: 'vendor-1',
    });

    const result = await service.listMine(vendorActor, { page: 2, limit: 20 } as never);

    expect(vendorsService.getApprovedVendorIdForUser).toHaveBeenCalledWith('user-9');
    const args = (productsRepository.findAndCount.mock.calls as unknown as Array<[{ where: { vendorId: string }; skip: number; take: number }]>)[0][0];
    expect(args.where.vendorId).toBe('vendor-1');
    expect(args.skip).toBe(20);
    expect(args.take).toBe(20);
    expect(result).toMatchObject({ total: 41, page: 2, limit: 20 });
  });

  it('applies the approval and active filters when given', async () => {
    const { service, productsRepository } = buildService();
    await service.listMine(vendorActor, {
      page: 1,
      limit: 10,
      approvalStatus: ProductApprovalStatus.PENDING,
      isActive: false,
    } as never);
    const args = (productsRepository.findAndCount.mock.calls as unknown as Array<[{ where: Record<string, unknown> }]>)[0][0];
    expect(args.where).toMatchObject({
      vendorId: 'vendor-1',
      approvalStatus: ProductApprovalStatus.PENDING,
      isActive: false,
    });
  });
});

describe('admin product counts', () => {
  it('groups counts by approval status and active state in SQL', async () => {
    const { service, productsRepository } = buildService({
      query: [
        { approval_status: 'pending', is_active: true, count: 2 },
        { approval_status: 'approved', is_active: false, count: 3 },
        { approval_status: 'changes_requested', is_active: true, count: 1 },
      ],
    });

    const counts = await service.adminCounts();

    expect(productsRepository.query).toHaveBeenCalledTimes(1);
    expect(counts).toEqual({
      pending: 2,
      approved: 3,
      rejected: 0,
      changesRequested: 1,
      active: 3,
      inactive: 3,
    });
  });
});

describe('min_price maintenance', () => {
  it('recomputes the minimum active variant price for the product', async () => {
    const { service } = buildService();
    const em = { query: vi.fn(async () => []) };

    await service.refreshMinPrice(em as never, 'product-7');

    expect(em.query).toHaveBeenCalledTimes(1);
    const [sql, params] = em.query.mock.calls[0] as unknown as [string, string[]];
    expect(sql).toContain('MIN(price)');
    expect(sql).toContain('is_active = true');
    expect(params).toEqual(['product-7']);
  });
});
