import { describe, expect, it, vi } from 'vitest';
import { CatalogImageBatchService } from '@/modules/catalog-imports/services/catalog-image-batch.service';

const img = (name: string, mimetype = 'image/jpeg') => ({
  originalname: name,
  buffer: Buffer.from(name),
  mimetype,
});

const build = (variants: Record<string, { productId: string; vendorId: string } | null>) => {
  const products = { addImage: vi.fn(async (..._args: unknown[]) => ({})) };
  const vendors = { getApprovedVendorIdForUser: vi.fn(async () => 'v1') };
  const variantsRepository = {
    findOne: vi.fn(async (args: { where: { sku: string } }) => {
      const hit = variants[args.where.sku];
      return hit ? { id: `var-${args.where.sku}`, productId: hit.productId, product: { vendorId: hit.vendorId } } : null;
    }),
  };
  const service = new CatalogImageBatchService(
    products as never,
    vendors as never,
    variantsRepository as never,
    {} as never,
    {} as never,
  );
  return { service, products };
};

const actor = { id: 'u1', email: 'v@x.com', role: 'vendor' as never, permissions: [] };

describe('image batch', () => {
  it('attaches images to a SKU in numeric order, not upload order', async () => {
    const { service, products } = build({ 'NB-1': { productId: 'p1', vendorId: 'v1' } });
    const files = [img('NB-1_2.jpg'), img('NB-1_1.jpg')];

    const result = await service.attachAsVendor(actor, files);

    expect(result.matched).toEqual([{ sku: 'NB-1', count: 2 }]);
    const order = products.addImage.mock.calls.map((call) => ((call as unknown[])[1] as Buffer).toString());
    expect(order).toEqual(['NB-1_1.jpg', 'NB-1_2.jpg']);
  });

  it('explains each file that cannot be matched', async () => {
    const { service } = build({
      'NB-1': { productId: 'p1', vendorId: 'v1' },
      OTHER: { productId: 'p9', vendorId: 'v2' },
    });
    const files = [
      img('notes.jpg'),
      img('GHOST_1.jpg'),
      img('OTHER_1.jpg'),
      img('NB-1_1.jpg'),
      img('NB-1_1.png'),
      img('NB-1_3.gif', 'image/gif'),
    ];

    const result = await service.attachAsVendor(actor, files);

    const reasons = Object.fromEntries(result.unmatched.map((u) => [u.file, u.reason]));
    expect(reasons['notes.jpg']).toContain('SKU_1.jpg');
    expect(reasons['GHOST_1.jpg']).toContain('was not found');
    expect(reasons['OTHER_1.jpg']).toContain('another vendor');
    expect(reasons['NB-1_1.png']).toContain('repeated');
    expect(reasons['NB-1_3.gif']).toContain('.gif is not allowed');
  });

  it('keeps going when one image fails to save', async () => {
    const { service, products } = build({ 'NB-1': { productId: 'p1', vendorId: 'v1' } });
    products.addImage.mockImplementation(async (...args: unknown[]) => {
      if ((args[1] as Buffer).toString() === 'NB-1_2.jpg') throw new Error('Image could not be uploaded');
      return {};
    });

    const result = await service.attachAsVendor(actor, [img('NB-1_1.jpg'), img('NB-1_2.jpg')]);

    expect(result.matched).toEqual([{ sku: 'NB-1', count: 1 }]);
    expect(result.unmatched).toEqual([{ file: 'NB-1_2.jpg', reason: 'Image could not be uploaded' }]);
  });
});
