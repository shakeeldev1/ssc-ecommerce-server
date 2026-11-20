import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VendorShipmentsService } from '@/modules/courier/services/vendor-shipments.service';

const VENDOR_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const BRANCH_ID = '44444444-4444-4444-8444-444444444444';
const SHIPMENT_ID = '55555555-5555-4555-8555-555555555555';

interface QueryArgs {
  where: { branch?: unknown; branchId?: string; id?: string };
}

const build = () => {
  const shipmentsRepository = {
    findAndCount: vi.fn().mockResolvedValue([[], 0]),
    findOne: vi.fn().mockResolvedValue(null),
  };
  const eventsRepository = { find: vi.fn().mockResolvedValue([]) };
  const vendorsService = {
    getApprovedVendorIdForUser: vi.fn().mockResolvedValue(VENDOR_ID),
  };
  const service = new VendorShipmentsService(
    shipmentsRepository as never,
    eventsRepository as never,
    vendorsService as never,
  );
  return { service, shipmentsRepository };
};

const lastListQuery = (repo: { findAndCount: { mock: { calls: unknown[][] } } }): QueryArgs =>
  repo.findAndCount.mock.calls[0][0] as QueryArgs;

describe('VendorShipmentsService scope', () => {
  it('only lists shipments whose branch belongs to the vendor', async () => {
    const { service, shipmentsRepository } = build();

    await service.list(USER_ID, { page: 1, limit: 20 });

    expect(lastListQuery(shipmentsRepository).where.branch).toEqual({ vendorId: VENDOR_ID });
  });

  it('keeps the vendor scope when a branch filter is applied', async () => {
    const { service, shipmentsRepository } = build();

    await service.list(USER_ID, { page: 1, limit: 20, branchId: BRANCH_ID });

    const query = lastListQuery(shipmentsRepository);
    expect(query.where.branch).toEqual({ vendorId: VENDOR_ID });
    expect(query.where.branchId).toBe(BRANCH_ID);
  });

  it('reports another vendor’s shipment as not found', async () => {
    const { service, shipmentsRepository } = build();

    await expect(service.getOne(USER_ID, SHIPMENT_ID)).rejects.toBeInstanceOf(NotFoundException);
    const query = shipmentsRepository.findOne.mock.calls[0][0] as QueryArgs;
    expect(query.where).toEqual({ id: SHIPMENT_ID, branch: { vendorId: VENDOR_ID } });
  });
});
