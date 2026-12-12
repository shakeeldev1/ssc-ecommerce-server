import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { CreateProductDto } from '@/modules/catalog/dto/create-product.dto';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { ProductsService } from '@/modules/catalog/products.service';

const vendor = { id: 'u-vendor', role: UserRole.VENDOR, email: 'v@example.com' } as never;
const admin = { id: 'u-admin', role: UserRole.SUPER_ADMIN, email: 'a@example.com' } as never;

const draft = (overrides: Record<string, unknown> = {}) => ({
  id: 'p-1',
  slug: 'cotton-tee',
  name: 'Cotton Tee',
  categoryId: 'c-1',
  vendorId: 'vendor-1',
  basePrice: 200,
  baseCompareAtPrice: null,
  approvalStatus: ProductApprovalStatus.DRAFT,
  ...overrides,
});

const makeService = (product = draft(), counts: { variants?: number; images?: number } = {}) => {
  const productsRepository = {
    create: vi.fn((values: Record<string, unknown>) => ({ ...values })),
    save: vi.fn(async (values: Record<string, unknown>) => ({ ...values, id: 'p-1' })),
    findOne: vi.fn(async (options: { where: { id?: string; slug?: string } }) =>
      options.where.id ? product : null,
    ),
  };
  const variantsRepository = { count: vi.fn(async () => counts.variants ?? 0) };
  const imagesRepository = { count: vi.fn(async () => counts.images ?? 1) };
  const inventoryService = { restock: vi.fn(async () => ({})) };
  const vendorBranchesService = { primaryBranchIdFor: vi.fn(async () => 'branch-1') };
  const service = new ProductsService(
    productsRepository as never,
    variantsRepository as never,
    imagesRepository as never,
    inventoryService as never,
    vendorBranchesService as never,
    {} as never,
    { getApprovedVendorIdForUser: vi.fn(async () => 'vendor-1') } as never,
    {} as never, // auditLogService
    {} as never, // reviewsService
    { transaction: vi.fn(async (work: (em: unknown) => unknown) => work({})) } as never, // dataSource
    { get: vi.fn() } as never, // configService
    { assertCardDiscountFits: vi.fn() } as never, // commissionAgreements
  );
  const createVariant = vi
    .spyOn(service as never as { createVariant: (...args: unknown[]) => Promise<unknown> }, 'createVariant')
    .mockResolvedValue({ id: 'v-1' });
  const transitionApproval = vi
    .spyOn(service as never as { transitionApproval: (...args: unknown[]) => Promise<void> }, 'transitionApproval')
    .mockResolvedValue(undefined);
  vi.spyOn(service as never as { assertCanManage: (...args: unknown[]) => Promise<void> }, 'assertCanManage').mockResolvedValue(
    undefined,
  );
  return { service, productsRepository, inventoryService, createVariant, transitionApproval };
};

const createInput = (overrides: Record<string, unknown> = {}) =>
  ({
    name: 'Cotton Tee',
    categoryId: '6f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b',
    price: 200,
    ...overrides,
  }) as never;

describe('product create (wizard step 1)', () => {
  it('creates a draft that already carries the price, with no options needed', async () => {
    const { service, productsRepository } = makeService();

    await service.create(createInput({ compareAtPrice: 250 }), admin);

    const saved = productsRepository.save.mock.calls[0][0] as Record<string, unknown>;
    expect(saved).toMatchObject({
      approvalStatus: ProductApprovalStatus.DRAFT,
      basePrice: 200,
      baseCompareAtPrice: 250,
    });
  });

  it('refuses a crossed-out price that is not above the price', async () => {
    const { service, productsRepository } = makeService();

    await expect(service.create(createInput({ compareAtPrice: 150 }), admin)).rejects.toThrow(
      'The crossed-out price must be higher than the price.',
    );
    expect(productsRepository.save).not.toHaveBeenCalled();
  });

  it('refuses a zero price at the service level', async () => {
    const { service } = makeService();

    await expect(service.create(createInput({ price: 0 }), admin)).rejects.toThrow(
      new BadRequestException('The price must be greater than zero.'),
    );
  });

  it('rejects a request with no price at the request level, with a clear message', async () => {
    const dto = plainToInstance(CreateProductDto, {
      name: 'Cotton Tee',
      categoryId: '6f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b',
    });

    const errors = await validate(dto);

    const priceError = errors.find((error) => error.property === 'price');
    expect(priceError).toBeDefined();
    expect(Object.values(priceError?.constraints ?? {}).join(' ')).toMatch(/price|number/i);
  });
});

describe('submitting a draft (wizard step 4)', () => {
  it('creates the single default option with the price and opening stock, then sends a vendor product to review', async () => {
    const { service, createVariant, inventoryService, transitionApproval } = makeService(draft(), {
      variants: 0,
    });

    await service.submitForReview('p-1', vendor, { stock: 25 });

    expect(createVariant).toHaveBeenCalledTimes(1);
    const [productId, dto] = createVariant.mock.calls[0] as [string, { sku: string; attributes: object }];
    expect(productId).toBe('p-1');
    expect(dto.sku).toMatch(/^COTTON-TEE-[0-9A-F]{6}$/);
    expect(dto.attributes).toEqual({});
    expect(inventoryService.restock).toHaveBeenCalledWith('v-1', 'branch-1', 25, 'u-vendor', 'Opening stock');
    expect(transitionApproval).toHaveBeenCalledWith(
      expect.anything(),
      'p-1',
      ProductApprovalStatus.DRAFT,
      ProductApprovalStatus.PENDING,
      'u-vendor',
      null,
    );
  });

  it('publishes a store manager product directly instead of sending it to review', async () => {
    const { service, transitionApproval } = makeService(draft({ vendorId: null }), { variants: 0 });

    await service.submitForReview('p-1', admin, { stock: 0 });

    expect(transitionApproval).toHaveBeenCalledWith(
      expect.anything(),
      'p-1',
      ProductApprovalStatus.DRAFT,
      ProductApprovalStatus.APPROVED,
      'u-admin',
      null,
    );
  });

  it('skips the default option when the product already has options, which carry their own stock', async () => {
    const { service, createVariant, inventoryService, transitionApproval } = makeService(draft(), {
      variants: 3,
    });

    await service.submitForReview('p-1', vendor, {});

    expect(createVariant).not.toHaveBeenCalled();
    expect(inventoryService.restock).not.toHaveBeenCalled();
    expect(transitionApproval).toHaveBeenCalled();
  });

  it('refuses a product without any image', async () => {
    const { service, transitionApproval } = makeService(draft(), { variants: 0, images: 0 });

    await expect(service.submitForReview('p-1', vendor, { stock: 5 })).rejects.toThrow(
      'Add at least one product image before submitting.',
    );
    expect(transitionApproval).not.toHaveBeenCalled();
  });

  it('asks for the stock when the product has no options and none is given', async () => {
    const { service, createVariant } = makeService(draft(), { variants: 0 });

    await expect(service.submitForReview('p-1', vendor, {})).rejects.toThrow(
      'Enter how many units you have to sell, since this product has no options.',
    );
    expect(createVariant).not.toHaveBeenCalled();
  });

  it('refuses to submit a product that has no price yet', async () => {
    const { service } = makeService(draft({ basePrice: null }), { variants: 0 });

    await expect(service.submitForReview('p-1', vendor, { stock: 5 })).rejects.toThrow(
      'Set the price before submitting the product.',
    );
  });
});

describe('admin decisions on drafts', () => {
  it('refuses to approve a draft the owner has not submitted', async () => {
    const { service, transitionApproval } = makeService(draft());

    await expect(
      service.setApproval('p-1', ProductApprovalStatus.APPROVED, admin),
    ).rejects.toThrow('The vendor has not submitted this product for review yet.');
    expect(transitionApproval).not.toHaveBeenCalled();
  });
});

describe('owner read of a product (wizard reload)', () => {
  it('returns a draft to its owner together with its bulk prices', async () => {
    const { service } = makeService(draft());
    const loadTiers = vi
      .spyOn(service as never as { loadPriceTiers: (...args: unknown[]) => Promise<unknown> }, 'loadPriceTiers')
      .mockResolvedValue([{ minQuantity: 5, pricePerUnit: 150 }]);

    const result = await service.findManaged('p-1', vendor);

    expect(result).toMatchObject({ id: 'p-1', approvalStatus: ProductApprovalStatus.DRAFT });
    expect(result.priceTiers).toEqual([{ minQuantity: 5, pricePerUnit: 150 }]);
    expect(loadTiers).toHaveBeenCalledWith('p-1');
  });
});
