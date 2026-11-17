import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { WholesaleQuotesService } from '@/modules/wholesale/wholesale-quotes.service';

const VARIANT_ID = '9d1c2b3a-0000-4000-8000-000000000002';
const BUYER_ID = '7c2d4e6f-1a1a-4b2b-8c8c-444455556666';

const buildVariant = (
  { variantActive = true, wholesaleEligible = true } = {},
  productOverrides: Record<string, unknown> = {},
) => ({
  id: VARIANT_ID,
  isActive: variantActive,
  isWholesaleEligible: wholesaleEligible,
  product: {
    isActive: true,
    approvalStatus: ProductApprovalStatus.APPROVED,
    vendorId: null,
    ...productOverrides,
  },
});

const buildService = (variant: unknown) => {
  const save = vi.fn((entity: unknown) => Promise.resolve(entity));
  const service = new WholesaleQuotesService(
    {
      create: (data: unknown) => data,
      save,
    } as never,
    {} as never,
    { findOne: vi.fn(() => Promise.resolve(variant)) } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, save };
};

const dto = { productVariantId: VARIANT_ID, requestedQuantity: 500, message: null };

describe('WholesaleQuotesService.createRequest', () => {
  it('opens an RFQ for an approved, active, wholesale-eligible variant', async () => {
    const { service, save } = buildService(buildVariant());

    await service.createRequest(BUYER_ID, dto as never);

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ buyerUserId: BUYER_ID, productVariantId: VARIANT_ID }),
    );
  });

  it('refuses an RFQ for a product still pending approval', async () => {
    const { service, save } = buildService(
      buildVariant({}, { approvalStatus: ProductApprovalStatus.PENDING }),
    );

    await expect(service.createRequest(BUYER_ID, dto as never)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses an RFQ for a deactivated product', async () => {
    const { service, save } = buildService(buildVariant({}, { isActive: false }));

    await expect(service.createRequest(BUYER_ID, dto as never)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses an RFQ for an inactive variant', async () => {
    const { service, save } = buildService(buildVariant({ variantActive: false }));

    await expect(service.createRequest(BUYER_ID, dto as never)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses an RFQ for a variant that is not wholesale-eligible', async () => {
    const { service, save } = buildService(buildVariant({ wholesaleEligible: false }));

    await expect(service.createRequest(BUYER_ID, dto as never)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(save).not.toHaveBeenCalled();
  });
});
