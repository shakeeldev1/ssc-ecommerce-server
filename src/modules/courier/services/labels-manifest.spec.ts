import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  LabelsManifestService,
  pakistanToday,
} from '@/modules/courier/services/labels-manifest.service';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';
import { DAY_MS, pakistanDayStart } from '@/modules/orders/utils/pakistan-day.util';

const COURIER_ID = '11111111-1111-4111-8111-111111111111';
const SHIPMENT_ID = '55555555-5555-4555-8555-555555555555';

const build = () => {
  const shipmentsRepository = {
    find: vi.fn().mockResolvedValue([]),
    findOne: vi.fn().mockResolvedValue(null),
  };
  const couriersRepository = {
    findOne: vi.fn().mockResolvedValue({ id: COURIER_ID, name: 'TCS', code: 'TCS' }),
  };
  const storeProfiles = { get: vi.fn().mockResolvedValue(null) };
  const service = new LabelsManifestService(
    shipmentsRepository as never,
    couriersRepository as never,
    storeProfiles as never,
  );
  return { service, shipmentsRepository };
};

describe('manifest query', () => {
  it('covers one Pakistan day for this courier only, leaving out cancelled parcels', async () => {
    const { service, shipmentsRepository } = build();

    await service.manifest(COURIER_ID, '2026-11-20');

    const query = shipmentsRepository.find.mock.calls[0][0] as {
      where: {
        courierId: string;
        bookedAt: { _value: [Date, Date] };
        status: { _value: ShipmentStatus };
      };
    };
    expect(query.where.courierId).toBe(COURIER_ID);
    const [start, end] = query.where.bookedAt._value;
    expect(start.toISOString()).toBe(pakistanDayStart('2026-11-20').toISOString());
    expect(end.getTime() - start.getTime()).toBe(DAY_MS);
    expect(query.where.status._value).toBe(ShipmentStatus.CANCELLED);
  });

  it('reads an unknown courier as not found', async () => {
    const { service } = build();
    const couriers = (
      service as unknown as { couriersRepository: { findOne: ReturnType<typeof vi.fn> } }
    ).couriersRepository;
    couriers.findOne.mockResolvedValueOnce(null);

    await expect(service.manifest(COURIER_ID, '2026-11-20')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('limits a courier’s label to their own parcels', async () => {
    const { service, shipmentsRepository } = build();

    await expect(service.label(SHIPMENT_ID, COURIER_ID)).rejects.toBeInstanceOf(NotFoundException);
    const query = shipmentsRepository.findOne.mock.calls[0][0] as {
      where: { id: string; courierId: string };
    };
    expect(query.where).toEqual({ id: SHIPMENT_ID, courierId: COURIER_ID });
  });

  it('names today by the Pakistan calendar, not UTC', () => {
    // 20:00 UTC on 19 Nov is already 1:00 on 20 Nov in Pakistan.
    expect(pakistanToday(new Date('2026-11-19T20:00:00Z'))).toBe('2026-11-20');
  });
});
