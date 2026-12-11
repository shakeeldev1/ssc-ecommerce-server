import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from '@/modules/catalog/products.service';

const row = (overrides: Record<string, unknown>) => ({
  id: 'v-1',
  product_id: 'p-1',
  product_name: 'Cotton Tee',
  sku: 'TS-RED-M',
  attributes: { color: 'Red', size: 'M' },
  is_active: true,
  signature: 'color=red|size=m',
  available_quantity: 4,
  order_item_count: 0,
  ...overrides,
});

const makeService = (rows: unknown[]) => {
  const query = vi.fn().mockResolvedValue(rows);
  const service = new ProductsService({ query } as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  return { service, query };
};

describe('ProductsService.duplicateVariantReport', () => {
  it('groups variants that share a product and an attribute combination', async () => {
    const { service } = makeService([
      row({ id: 'v-1', sku: 'TS-RED-M-A', available_quantity: 4, order_item_count: 2 }),
      row({ id: 'v-2', sku: 'TS-RED-M-B', available_quantity: 0, order_item_count: 0, is_active: false }),
    ]);

    const report = await service.duplicateVariantReport();

    expect(report.total).toBe(1);
    expect(report.groups[0]).toMatchObject({
      productId: 'p-1',
      productName: 'Cotton Tee',
      attributes: 'color=red|size=m',
    });
    expect(report.groups[0].variants).toEqual([
      { id: 'v-1', sku: 'TS-RED-M-A', attributes: { color: 'Red', size: 'M' }, isActive: true, availableQuantity: 4, orderItemCount: 2 },
      { id: 'v-2', sku: 'TS-RED-M-B', attributes: { color: 'Red', size: 'M' }, isActive: false, availableQuantity: 0, orderItemCount: 0 },
    ]);
  });

  it('keeps different combinations of the same product in separate groups', async () => {
    const { service } = makeService([
      row({ id: 'v-1', signature: 'color=red|size=m' }),
      row({ id: 'v-2', signature: 'color=red|size=m' }),
      row({ id: 'v-3', signature: 'color=blue|size=m' }),
      row({ id: 'v-4', signature: 'color=blue|size=m' }),
    ]);

    const report = await service.duplicateVariantReport();

    expect(report.total).toBe(2);
    expect(report.groups.map((g) => g.attributes)).toEqual(['color=red|size=m', 'color=blue|size=m']);
  });

  it('returns an empty report when no duplicates exist', async () => {
    const { service, query } = makeService([]);

    const report = await service.duplicateVariantReport();

    expect(report).toEqual({ groups: [], total: 0 });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('HAVING COUNT(*) > 1');
  });
});
