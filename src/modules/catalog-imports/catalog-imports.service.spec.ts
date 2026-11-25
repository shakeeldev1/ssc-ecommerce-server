import { describe, expect, it, vi } from 'vitest';
import { CatalogImportsService } from '@/modules/catalog-imports/services/catalog-imports.service';
import { CatalogImageBatchService } from '@/modules/catalog-imports/services/catalog-image-batch.service';
import { BackgroundJobStatus, BackgroundJobType } from '@/modules/background-jobs/enums/background-job.enum';
import { VENDOR_IMPORT_COLUMNS } from '@/modules/catalog-imports/utils/import-template';

const HEADER = [...VENDOR_IMPORT_COLUMNS];

/** Builds a stored row as the upload step would have written it. */
const storedRow = (id: string, rowNumber: number, values: Record<string, string>) => ({
  id,
  jobId: 'src',
  rowNumber,
  raw: HEADER.map((column) => values[column] ?? ''),
  valid: true,
  errors: [],
  outcome: 'pending',
  errorText: null,
  productId: null,
});

const product = (slug: string, sku: string, extra: Record<string, string> = {}) => ({
  product_slug: slug,
  product_name: slug.toUpperCase(),
  description: '',
  category_slug: 'notebooks',
  brand_name: '',
  is_student_discount_eligible: 'false',
  vendor_card_discount_percent: '',
  sku,
  variant_attributes: 'Pack=1',
  price: '100',
  compare_at_price: '',
  branch_name: '',
  quantity: '0',
  ...extra,
});

const buildImports = (rows: ReturnType<typeof storedRow>[]) => {
  const handlers = new Map<string, (job: never) => Promise<BackgroundJobStatus>>();
  const jobs = {
    registerHandler: vi.fn((type: string, handler: (job: never) => Promise<BackgroundJobStatus>) => {
      handlers.set(type, handler);
    }),
    findById: vi.fn(async () => ({
      id: 'src',
      type: BackgroundJobType.CATALOG_IMPORT_VALIDATE,
      status: BackgroundJobStatus.READY,
      vendorId: 'v1',
      payload: { header: HEADER, admin: false, vendorId: 'v1', vendorUserId: 'u1' },
    })),
    setStatus: vi.fn(async () => undefined),
    updateProgress: vi.fn(async () => undefined),
    enqueue: vi.fn(async () => ({ id: 'commit-job' })),
    kick: vi.fn(),
  };
  const products = {
    create: vi.fn(async (dto: { name: string }) => ({ id: `p-${dto.name}` })),
    createVariant: vi.fn(async (productId: string, dto: { sku: string }) => {
      if (dto.sku === 'A-2') throw new Error('Variant price is invalid');
      return { id: `var-${dto.sku}` };
    }),
    setVariantStock: vi.fn(async () => ({})),
  };
  const rowsRepository = {
    find: vi.fn(async () => rows),
    update: vi.fn(async () => undefined),
    count: vi.fn(async (..._args: unknown[]) => rows.length),
    insert: vi.fn(async () => undefined),
  };
  const usersRepository = { findOne: vi.fn(async () => ({ id: 'u1', email: 'vendor@example.com' })) };
  const service = new CatalogImportsService(
    jobs as never,
    products as never,
    { getApprovedVendorIdForUser: vi.fn(async () => 'v1') } as never,
    { listMine: vi.fn(async () => [{ id: 'b1', name: 'Main Branch' }]) } as never,
    {
      transaction: vi.fn(async (cb: (em: unknown) => unknown) => cb({ getRepository: () => rowsRepository })),
      getRepository: () => ({ delete: vi.fn(async () => undefined) }),
    } as never,
    rowsRepository as never,
    { find: vi.fn(async () => [{ id: 'c1', slug: 'notebooks' }]) } as never,
    { find: vi.fn(async () => []) } as never,
    { find: vi.fn(async () => []) } as never,
    { findOne: vi.fn(async () => ({ id: 'v1', userId: 'u1' })) } as never,
    usersRepository as never,
  );
  service.onModuleInit();
  const runCommit = (job: object) => handlers.get(BackgroundJobType.CATALOG_IMPORT_COMMIT)!(job as never);
  return { service, jobs, products, rowsRepository, runCommit };
};

describe('commit isolation', () => {
  it('a product with a failing row is removed whole; other products still commit', async () => {
    const rows = [
      storedRow('r1', 2, product('a', 'A-1')),
      storedRow('r2', 3, product('a', 'A-2')),
      storedRow('r3', 4, product('b', 'B-1')),
    ];
    const { jobs, rowsRepository, runCommit } = buildImports(rows);

    const finalStatus = await runCommit({
      id: 'commit-job',
      type: BackgroundJobType.CATALOG_IMPORT_COMMIT,
      payload: { sourceJobId: 'src' },
    });

    expect(finalStatus).toBe(BackgroundJobStatus.DONE);
    // Product A has a failing row, so it is removed as a whole and none of its rows are created.
    expect(rowsRepository.update).toHaveBeenCalledWith('r1', {
      outcome: 'failed',
      errorText: 'Not created: another row of this product failed (Variant price is invalid)',
    });
    expect(rowsRepository.update).toHaveBeenCalledWith('r2', {
      outcome: 'failed',
      errorText: 'Variant price is invalid',
    });
    expect(rowsRepository.update).toHaveBeenCalledWith('r3', { outcome: 'created', productId: 'p-B' });
    expect(jobs.setStatus).toHaveBeenLastCalledWith('src', BackgroundJobStatus.DONE);
  });

  it('a product that cannot be created fails only its own rows', async () => {
    const rows = [storedRow('r1', 2, product('broken', 'X-1')), storedRow('r2', 3, product('fine', 'Y-1'))];
    const { products, rowsRepository, runCommit } = buildImports(rows);
    products.create.mockImplementation(async (dto: { name: string }) => {
      if (dto.name === 'BROKEN') throw new Error('Category is not active');
      return { id: `p-${dto.name}` };
    });

    await runCommit({ id: 'commit-job', type: BackgroundJobType.CATALOG_IMPORT_COMMIT, payload: { sourceJobId: 'src' } });

    expect(rowsRepository.update).toHaveBeenCalledWith('r1', {
      outcome: 'failed',
      errorText: 'Product could not be created: Category is not active',
    });
    expect(rowsRepository.update).toHaveBeenCalledWith('r2', { outcome: 'created', productId: 'p-FINE' });
  });

  it('a commit is refused while any row still has errors', async () => {
    const bad = { ...storedRow('r1', 2, product('a', 'A-1')), valid: false };
    const { service, rowsRepository } = buildImports([bad]);
    // Two rows in the file, one valid: commit must still be refused.
    rowsRepository.count.mockImplementation(async (...args: unknown[]) => {
      const opts = args[0] as { where: { valid?: boolean } };
      return opts.where.valid === true ? 1 : 2;
    });
    await expect(
      service.commit('src', { id: 'u1', email: 'a', role: 'vendor' as never, permissions: [] }, false),
    ).rejects.toThrow('row(s) have errors');
  });
});
