import { describe, expect, it, vi } from 'vitest';
import { VendorStockService } from '@/modules/inventory/vendor-stock.service';

const VENDOR_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const BRANCH_A = '44444444-4444-4444-8444-444444444444';
const BRANCH_B = '55555555-5555-4555-8555-555555555555';

type Call = { method: string; args: unknown[] };

/** A fake TypeORM query builder that records every call and returns fixed results. */
const fakeBuilder = (result: { variants: unknown[]; total: number }) => {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {};
  const chain = (method: string) =>
    vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  for (const method of [
    'innerJoinAndSelect',
    'where',
    'andWhere',
    'orderBy',
    'skip',
    'take',
  ]) {
    builder[method] = chain(method);
  }
  builder.clone = vi.fn(() => builder);
  builder.getCount = vi.fn(async () => result.total);
  builder.getMany = vi.fn(async () => result.variants);
  return { builder, calls };
};

const variant = (id: string, sku: string, name: string) => ({
  id,
  productId: `p-${id}`,
  sku,
  attributes: {},
  product: { name },
});

const build = (options: {
  variants: unknown[];
  total: number;
  branches?: Array<{ id: string }>;
  inventoryRows?: unknown[];
}) => {
  const { builder, calls } = fakeBuilder({ variants: options.variants, total: options.total });
  const variantsRepository = { createQueryBuilder: vi.fn(() => builder) };
  const inventoryRepository = {
    find: vi.fn(async () => options.inventoryRows ?? []),
  };
  const vendorsService = {
    getApprovedVendorIdForUser: vi.fn(async () => VENDOR_ID),
  };
  const vendorBranchesService = {
    listMine: vi.fn(async () => options.branches ?? [{ id: BRANCH_A }, { id: BRANCH_B }]),
  };
  const service = new VendorStockService(
    variantsRepository as never,
    inventoryRepository as never,
    vendorsService as never,
    vendorBranchesService as never,
    {} as never,
    {} as never,
  );
  return { service, calls, inventoryRepository, vendorsService, vendorBranchesService };
};

const findCall = (calls: Call[], method: string) => calls.find((call) => call.method === method);

describe('VendorStockService.overview paging and search', () => {
  it('returns only the requested page, with the total across all pages', async () => {
    const { service, calls } = build({
      variants: [variant('v1', 'SKU-1', 'Notebook')],
      total: 60,
    });

    const result = await service.overview(USER_ID, { page: 3, limit: 20 });

    expect(findCall(calls, 'skip')?.args).toEqual([40]);
    expect(findCall(calls, 'take')?.args).toEqual([20]);
    expect(result.total).toBe(60);
    expect(result.page).toBe(3);
    expect(result.limit).toBe(20);
    expect(result.variants).toHaveLength(1);
  });

  it('defaults to page 1 with 25 rows', async () => {
    const { service, calls } = build({ variants: [], total: 0 });

    const result = await service.overview(USER_ID);

    expect(findCall(calls, 'skip')?.args).toEqual([0]);
    expect(findCall(calls, 'take')?.args).toEqual([25]);
    expect(result).toMatchObject({ page: 1, limit: 25, total: 0, variants: [] });
  });

  it('searches by SKU and by product name with escaped, bound parameters', async () => {
    const { service, calls } = build({ variants: [], total: 0 });

    await service.overview(USER_ID, { q: '50%_off' });

    const conditions = calls.filter((call) => call.method === 'andWhere');
    const searchCall = conditions.find((call) => String(call.args[0]).includes('variant.sku ILIKE'));
    expect(searchCall).toBeDefined();
    expect(String(searchCall?.args[0])).toContain('product.name ILIKE');
    expect(String(searchCall?.args[0])).toContain('<% product.name');
    const params = searchCall?.args[1] as Record<string, string>;
    expect(params.skuLike).toBe('%50\\%\\_off%');
    expect(params.nameLike).toBe('%50\\%\\_off%');
    expect(params.nameTerm).toBe('50%_off');
  });

  it('filters to variants at or below their threshold, or out of stock, at the vendor branches', async () => {
    const { service, calls } = build({ variants: [], total: 0 });

    await service.overview(USER_ID, { lowOnly: true });

    const lowCall = calls.find(
      (call) => call.method === 'andWhere' && String(call.args[0]).includes('EXISTS'),
    );
    expect(lowCall).toBeDefined();
    expect(String(lowCall?.args[0])).toContain('inv.available_quantity <= 0');
    expect(String(lowCall?.args[0])).toContain('inv.available_quantity <= inv.low_stock_threshold');
    expect(lowCall?.args[1]).toEqual({ branchIds: [BRANCH_A, BRANCH_B] });
  });

  it('returns nothing for lowOnly when the vendor has no branches', async () => {
    const { service, calls } = build({ variants: [], total: 0, branches: [] });

    await service.overview(USER_ID, { lowOnly: true });

    expect(calls.some((call) => call.method === 'andWhere' && call.args[0] === '1 = 0')).toBe(true);
  });

  it('scopes the query to the calling vendor and loads stock only for the page', async () => {
    const { service, calls, inventoryRepository, vendorsService } = build({
      variants: [variant('v1', 'SKU-1', 'Notebook'), variant('v2', 'SKU-2', 'Pen')],
      total: 2,
      inventoryRows: [
        {
          productVariantId: 'v1',
          branchId: BRANCH_A,
          availableQuantity: 4,
          reservedQuantity: 0,
          damagedQuantity: 0,
          totalSoldQuantity: 1,
          lowStockThreshold: 5,
        },
      ],
    });

    const result = await service.overview(USER_ID, { page: 1, limit: 2 });

    expect(vendorsService.getApprovedVendorIdForUser).toHaveBeenCalledWith(USER_ID);
    expect(findCall(calls, 'where')?.args).toEqual([
      'product.vendorId = :vendorId',
      { vendorId: VENDOR_ID },
    ]);
    expect(inventoryRepository.find).toHaveBeenCalledWith({
      where: {
        productVariantId: expect.anything(),
        branchId: expect.anything(),
      },
    });
    expect(inventoryRepository.find).toHaveBeenCalledTimes(1);
    expect(result.variants[0].places).toHaveLength(1);
    expect(result.variants[0].places[0].status).toBe('low_stock');
    expect(result.variants[1].places).toHaveLength(0);
  });
});
