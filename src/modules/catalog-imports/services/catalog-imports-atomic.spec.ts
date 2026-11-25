import { describe, expect, it, vi } from 'vitest';
import { CatalogImportsService } from '@/modules/catalog-imports/services/catalog-imports.service';
import { Product } from '@/modules/catalog/entities/product.entity';

// A product in an import is all-or-nothing: a stock failure must leave no product row, while
// a clean product still commits.

const cells = {
  product_slug: 'a5-notebook',
  product_name: 'A5 Notebook',
  description: '',
  category_slug: 'notebooks',
  brand_name: '',
  is_student_discount_eligible: 'no',
  vendor_card_discount_percent: '',
  sku: 'NB-A5',
  variant_attributes: 'pack=3',
  price: '450',
  compare_at_price: '',
  branch_name: '',
  quantity: '20',
};

const group = {
  slug: 'a5-notebook',
  rows: [{ row: { id: 'row-1' } as never, cells }],
};

const vendor = {
  vendorId: 'vendor-1',
  vendorUserId: 'user-1',
  vendorEmail: 'v@example.com',
  actor: { id: 'user-1', email: 'v@example.com', role: 'vendor', permissions: [] },
} as never;

const build = (stockError: Error | null) => {
  const productDelete = vi.fn(async () => undefined);
  const products = {
    create: vi.fn(async () => ({ id: 'product-1' })),
    createVariant: vi.fn(async () => ({ id: 'variant-1' })),
    setVariantStock: vi.fn(async () => {
      if (stockError) throw stockError;
    }),
  };
  const rowsRepository = { update: vi.fn(async () => undefined) };
  const dataSource = {
    getRepository: vi.fn((entity: unknown) => {
      expect(entity).toBe(Product);
      return { delete: productDelete };
    }),
  };
  const service = Object.assign(Object.create(CatalogImportsService.prototype), {
    products,
    rowsRepository,
    dataSource,
  }) as unknown as {
    commitProductGroup: (
      g: typeof group,
      v: unknown,
      c: Map<string, string>,
      b: Map<string, string>,
      br: Map<string, string>,
      primary: string | undefined,
    ) => Promise<void>;
  };
  return { service, productDelete, rowsRepository };
};

const maps = () => ({
  categories: new Map([['notebooks', 'cat-1']]),
  brands: new Map<string, string>(),
  branches: new Map<string, string>(),
});

describe('catalog import product atomicity', () => {
  it('removes the product and marks its rows failed when stock creation fails', async () => {
    const { service, productDelete, rowsRepository } = build(new Error('stock service down'));
    const m = maps();

    await service.commitProductGroup(group, vendor, m.categories, m.brands, m.branches, 'branch-1');

    expect(productDelete).toHaveBeenCalledWith('product-1');
    const lastCall = rowsRepository.update.mock.calls.at(-1) as unknown as [string, { outcome: string; errorText: string }];
    expect(lastCall[0]).toBe('row-1');
    expect(lastCall[1].outcome).toBe('failed');
    expect(lastCall[1].errorText).toContain('stock service down');
    const writes = rowsRepository.update.mock.calls as unknown as Array<[string, { outcome?: string }]>;
    expect(writes.some(([, value]) => value.outcome === 'created')).toBe(false);
  });

  it('keeps the product and marks its rows created when every step succeeds', async () => {
    const { service, productDelete, rowsRepository } = build(null);
    const m = maps();

    await service.commitProductGroup(group, vendor, m.categories, m.brands, m.branches, 'branch-1');

    expect(productDelete).not.toHaveBeenCalled();
    expect(rowsRepository.update).toHaveBeenCalledWith('row-1', {
      outcome: 'created',
      productId: 'product-1',
    });
  });
});
