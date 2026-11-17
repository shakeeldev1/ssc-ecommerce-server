import { describe, expect, it, vi } from 'vitest';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { PricingService } from '@/modules/pricing/pricing.service';

const VARIANT_ID = '9d1c2b3a-0000-4000-8000-000000000001';

const tier = { id: 't-1', productVariantId: VARIANT_ID, minQuantity: 10, pricePerUnit: 90 };

const buildVariant = (productOverrides: Record<string, unknown> = {}, isActive = true) => ({
  id: VARIANT_ID,
  isActive,
  product: {
    isActive: true,
    approvalStatus: ProductApprovalStatus.APPROVED,
    vendorId: null,
    ...productOverrides,
  },
});

const buildService = (variant: unknown) => {
  const tiersFind = vi.fn(() => Promise.resolve([tier]));
  const variantFindOne = vi.fn(() => Promise.resolve(variant));
  const service = new PricingService(
    { find: tiersFind } as never,
    {} as never,
    { findOne: variantFindOne } as never,
    {} as never,
    {} as never,
  );
  return { service, tiersFind };
};

describe('PricingService.listPublicTiers', () => {
  it('returns the tiers for a purchasable variant', async () => {
    const { service, tiersFind } = buildService(buildVariant());

    await expect(service.listPublicTiers(VARIANT_ID)).resolves.toEqual([tier]);
    expect(tiersFind).toHaveBeenCalledTimes(1);
  });

  it('hides tiers for a product that is not approved', async () => {
    const { service, tiersFind } = buildService(
      buildVariant({ approvalStatus: ProductApprovalStatus.PENDING }),
    );

    await expect(service.listPublicTiers(VARIANT_ID)).resolves.toEqual([]);
    expect(tiersFind).not.toHaveBeenCalled();
  });

  it('hides tiers for an inactive variant', async () => {
    const { service, tiersFind } = buildService(buildVariant({}, false));

    await expect(service.listPublicTiers(VARIANT_ID)).resolves.toEqual([]);
    expect(tiersFind).not.toHaveBeenCalled();
  });

  it('returns no tiers for an unknown variant, the same as a hidden one', async () => {
    const { service } = buildService(null);

    await expect(service.listPublicTiers(VARIANT_ID)).resolves.toEqual([]);
  });
});
