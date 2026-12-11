import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CodRemittance } from '@/modules/courier/entities/cod-remittance.entity';
import { CodRemittanceAllocation } from '@/modules/courier/entities/cod-remittance-allocation.entity';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { CouriersService } from '@/modules/courier/services/couriers.service';

interface Fixture {
  original?: Record<string, unknown> | null;
  held?: { shipment_id: string; remaining: string }[];
}

const buildService = ({ original = { id: 'rem-1', courierId: 'c1', adjustsRemittanceId: null }, held = [] }: Fixture) => {
  const allocationsSaved: { shipmentId: string; amount: number }[] = [];
  const remittanceRepo = {
    findOne: vi.fn(async () => original),
    create: vi.fn((row: object) => row),
    save: vi.fn(async (row: object) => ({ id: 'adj-1', ...row })),
  };
  const allocationRepo = {
    create: vi.fn((row: object) => row),
    save: vi.fn(async (row: { shipmentId: string; amount: number }) => {
      allocationsSaved.push({ shipmentId: row.shipmentId, amount: row.amount });
      return row;
    }),
  };
  const shipmentRepo = {
    findOne: vi.fn(async () => ({ id: 's', codAmount: 500, codReceivedAmount: 500 })),
    save: vi.fn(async (row: object) => row),
  };
  const courierRepo = { findOne: vi.fn(async () => ({ id: 'c1', name: 'TCS' })) };
  const em = {
    getRepository: vi.fn((entity: unknown) => {
      if (entity === CodRemittance) return remittanceRepo;
      if (entity === CodRemittanceAllocation) return allocationRepo;
      if (entity === Shipment) return shipmentRepo;
      if (entity === CourierCompany) return courierRepo;
      throw new Error('unexpected repository');
    }),
    query: vi.fn(async () => held),
  };
  const dataSource = { transaction: async (cb: (manager: typeof em) => unknown) => cb(em) };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new CouriersService(
    courierRepo as never,
    shipmentRepo as never,
    dataSource as never,
    audit as never,
  );
  return { service, allocationsSaved, audit, remittanceRepo };
};

describe('COD remittance adjustments (H13)', () => {
  it('refuses a zero adjustment', async () => {
    const { service } = buildService({});
    await expect(service.adjustRemittance('u1', 'rem-1', { amount: 0, reason: 'test' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses to adjust an adjustment row; the original is the one to correct', async () => {
    const { service } = buildService({ original: { id: 'adj-9', courierId: 'c1', adjustsRemittanceId: 'rem-1' } });
    await expect(service.adjustRemittance('u1', 'adj-9', { amount: -10, reason: 'test' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses a negative adjustment larger than the remittance still holds', async () => {
    const { service } = buildService({ held: [{ shipment_id: 's1', remaining: '300' }] });
    await expect(service.adjustRemittance('u1', 'rem-1', { amount: -500, reason: 'over' })).rejects.toThrow(
      /Only 300 is still held/,
    );
  });

  it('reverses allocations newest-first across shipments and writes linked negative rows', async () => {
    const { service, allocationsSaved, audit } = buildService({
      held: [
        { shipment_id: 's1', remaining: '300' },
        { shipment_id: 's2', remaining: '200' },
      ],
    });
    const adjustment = await service.adjustRemittance('u1', 'rem-1', { amount: -400, reason: 'double counted' });
    expect(allocationsSaved).toEqual([
      { shipmentId: 's1', amount: -300 },
      { shipmentId: 's2', amount: -100 },
    ]);
    expect(adjustment.adjustsRemittanceId).toBe('rem-1');
    expect(adjustment.amount).toBe(-400);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'courier.cod_adjusted' }));
  });
});
