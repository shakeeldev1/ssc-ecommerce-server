import { describe, expect, it } from 'vitest';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';
import { COURIER_RECORDABLE_STEPS } from '@/modules/courier/services/courier-portal.service';

describe('courier recordable steps', () => {
  it('lets a courier record what happens on the road', () => {
    expect(COURIER_RECORDABLE_STEPS).toEqual(
      expect.arrayContaining([
        ShipmentStatus.PICKED_UP,
        ShipmentStatus.IN_TRANSIT,
        ShipmentStatus.OUT_FOR_DELIVERY,
        ShipmentStatus.DELIVERED,
        ShipmentStatus.DELIVERY_FAILED,
        ShipmentStatus.RETURNED,
      ]),
    );
  });

  it('keeps booking and cancelling with the store', () => {
    expect(COURIER_RECORDABLE_STEPS).not.toContain(ShipmentStatus.BOOKED);
    expect(COURIER_RECORDABLE_STEPS).not.toContain(ShipmentStatus.CANCELLED);
  });
});
