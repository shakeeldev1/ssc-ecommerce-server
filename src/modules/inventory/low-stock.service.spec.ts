import { describe, expect, it, vi } from 'vitest';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { ListLowStockQueryDto } from '@/modules/inventory/dto/list-low-stock-query.dto';

type Call = { method: string; args: unknown[] };

/** Records every query-builder call so the SQL intent can be asserted without a database. */
const SUMMARY_ROW = { count: '3763', outOfStock: '12', deficit: '940', damaged: '7' };

const fakeBuilder = (rows: unknown[], total: number) => {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of [
    'leftJoin',
    'leftJoinAndSelect',
    'where',
    'andWhere',
    'select',
    'addSelect',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
  ]) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.getManyAndCount = vi.fn(async () => [rows, total]);
  builder.getRawOne = vi.fn(async () => SUMMARY_ROW);
  return { builder: builder as Record<string, ReturnType<typeof vi.fn>>, calls };
};

const build = (rows: unknown[] = [], total = 0) => {
  const { builder, calls } = fakeBuilder(rows, total);
  const repo = {
    createQueryBuilder: vi.fn(() => builder),
    find: vi.fn(async () => {
      throw new Error('low stock must not load every row with find()');
    }),
  };
  const service = Object.assign(Object.create(InventoryService.prototype), {
    inventoryRepository: repo,
  }) as InventoryService;
  return { service, repo, builder, calls };
};

const run = (query: Partial<ListLowStockQueryDto>) => {
  const ctx = build([{ id: 'inv-1' }], 1);
  return ctx.service.listLowStock(query as ListLowStockQueryDto).then((result) => ({ ...ctx, result }));
};

describe('InventoryService.listLowStock (paged in SQL)', () => {
  it('returns items with page metadata and card totals from the summary query', async () => {
    const { result, builder } = await run({ page: 2, limit: 10 });
    expect(result).toEqual({
      items: [{ id: 'inv-1' }],
      total: 1,
      page: 2,
      limit: 10,
      stats: { count: 3763, outOfStock: 12, deficit: 940, damaged: 7 },
    });
    expect(builder.getManyAndCount).toHaveBeenCalledTimes(1);
    expect(builder.getRawOne).toHaveBeenCalledTimes(1);
  });

  it('computes card totals in SQL over the whole low-stock set, not the page or search', async () => {
    const { calls } = await run({ q: 'bravo' });
    const summarySelects = calls.filter((c) => c.method === 'addSelect').map((c) => String(c.args[0]));
    expect(summarySelects.some((sql) => sql.includes('FILTER (WHERE inv.available_quantity <= 0)'))).toBe(true);
    expect(summarySelects.some((sql) => sql.includes('GREATEST(inv.low_stock_threshold - inv.available_quantity, 0)'))).toBe(true);
    expect(summarySelects.some((sql) => sql.includes('SUM(inv.damaged_quantity)'))).toBe(true);
  });

  it('pages with skip and take, using defaults of page 1 and limit 50', async () => {
    const { calls } = await run({});
    expect(calls.find((c) => c.method === 'skip')?.args).toEqual([0]);
    expect(calls.find((c) => c.method === 'take')?.args).toEqual([50]);

    const second = await run({ page: 3, limit: 20 });
    expect(second.calls.find((c) => c.method === 'skip')?.args).toEqual([40]);
    expect(second.calls.find((c) => c.method === 'take')?.args).toEqual([20]);
  });

  it('keeps store-owned rows and rows of active branches only, in SQL', async () => {
    const { calls } = await run({});
    const where = calls.find((c) => c.method === 'where');
    expect(String(where?.args[0])).toContain('inv.branchId IS NULL');
    expect(String(where?.args[0])).toContain('branch.status = :activeStatus');
    expect(where?.args[1]).toEqual({ activeStatus: 'active' });
  });

  it('applies the threshold comparison in SQL', async () => {
    const { calls } = await run({});
    const threshold = calls.find(
      (c) => c.method === 'andWhere' && String(c.args[0]).includes('lowStockThreshold'),
    );
    expect(threshold?.args[0]).toBe('inv.availableQuantity <= inv.lowStockThreshold');
  });

  it('orders the most urgent rows first, then by id', async () => {
    const { calls } = await run({});
    expect(calls.find((c) => c.method === 'orderBy')?.args).toEqual([
      'inv.availableQuantity',
      'ASC',
    ]);
    expect(calls.find((c) => c.method === 'addOrderBy')?.args).toEqual(['inv.id', 'ASC']);
  });

  it('searches product name or SKU when q is given', async () => {
    const { calls } = await run({ q: '  Bravo ' });
    const search = calls.find((c) => c.method === 'andWhere' && String(c.args[0]).includes('ILIKE'));
    expect(String(search?.args[0])).toContain('product.name ILIKE :pattern');
    expect(String(search?.args[0])).toContain('variant.sku ILIKE :pattern');
    expect(search?.args[1]).toEqual({ pattern: '%Bravo%' });
  });

  it('escapes LIKE wildcards in the search text', async () => {
    const { calls } = await run({ q: '50%_off' });
    const search = calls.find((c) => c.method === 'andWhere' && String(c.args[0]).includes('ILIKE'));
    expect(search?.args[1]).toEqual({ pattern: '%50\\%\\_off%' });
  });

  it('adds no search clause when q is empty or blank', async () => {
    const { calls } = await run({ q: '   ' });
    expect(calls.some((c) => c.method === 'andWhere' && String(c.args[0]).includes('ILIKE'))).toBe(
      false,
    );
  });

  it('never loads every stock row with find()', async () => {
    const { repo } = await run({});
    expect(repo.find).not.toHaveBeenCalled();
  });
});
