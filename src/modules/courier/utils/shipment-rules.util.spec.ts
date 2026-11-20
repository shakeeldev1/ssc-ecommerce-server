import { describe, expect, it } from 'vitest';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';
import {
  allGroupsDelivered,
  allocateCodFifo,
  canMoveShipment,
  splitCodAmount,
} from '@/modules/courier/utils/shipment-rules.util';

describe('canMoveShipment', () => {
  it('follows the delivery path forward', () => {
    expect(canMoveShipment(ShipmentStatus.BOOKED, ShipmentStatus.PICKED_UP)).toBe(true);
    expect(canMoveShipment(ShipmentStatus.OUT_FOR_DELIVERY, ShipmentStatus.DELIVERED)).toBe(true);
  });

  it('refuses to skip steps or move backwards', () => {
    expect(canMoveShipment(ShipmentStatus.BOOKED, ShipmentStatus.DELIVERED)).toBe(false);
    expect(canMoveShipment(ShipmentStatus.IN_TRANSIT, ShipmentStatus.BOOKED)).toBe(false);
  });

  it('treats delivered, returned and cancelled as final', () => {
    expect(canMoveShipment(ShipmentStatus.DELIVERED, ShipmentStatus.RETURNED)).toBe(false);
    expect(canMoveShipment(ShipmentStatus.CANCELLED, ShipmentStatus.BOOKED)).toBe(false);
  });

  it('allows cancelling only before pickup', () => {
    expect(canMoveShipment(ShipmentStatus.BOOKED, ShipmentStatus.CANCELLED)).toBe(true);
    expect(canMoveShipment(ShipmentStatus.PICKED_UP, ShipmentStatus.CANCELLED)).toBe(false);
  });
});

describe('splitCodAmount', () => {
  it('splits in proportion to each group’s value and always adds up to the total', () => {
    const parts = splitCodAmount(1000, [100, 200]);
    expect(parts).toEqual([333.33, 666.67]);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1000, 2);
  });

  it('settles rounding so the parts equal the total exactly', () => {
    const parts = splitCodAmount(100, [1, 1, 1]);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  it('gives a single group the whole amount', () => {
    expect(splitCodAmount(2450.5, [2450.5])).toEqual([2450.5]);
  });

  it('returns nothing for no groups', () => {
    expect(splitCodAmount(500, [])).toEqual([]);
  });

  it('gives everything to the first group when no group has value', () => {
    expect(splitCodAmount(80, [0, 0])).toEqual([80, 0]);
  });
});

describe('allocateCodFifo', () => {
  const shipments = [
    { id: 'old', outstanding: 300 },
    { id: 'mid', outstanding: 200 },
    { id: 'new', outstanding: 500 },
  ];

  it('fills the oldest shipment first and spills into the next', () => {
    expect(allocateCodFifo(shipments, 450)).toEqual({
      allocations: [
        { shipmentId: 'old', amount: 300 },
        { shipmentId: 'mid', amount: 150 },
      ],
      unallocated: 0,
    });
  });

  it('reports what could not be placed when the remittance is larger than the outstanding COD', () => {
    const result = allocateCodFifo(shipments, 1200);
    expect(result.allocations.reduce((sum, item) => sum + item.amount, 0)).toBe(1000);
    expect(result.unallocated).toBe(200);
  });

  it('skips shipments with nothing outstanding', () => {
    const result = allocateCodFifo(
      [
        { id: 'settled', outstanding: 0 },
        { id: 'owed', outstanding: 80 },
      ],
      50,
    );
    expect(result.allocations).toEqual([{ shipmentId: 'owed', amount: 50 }]);
  });
});

describe('allGroupsDelivered', () => {
  const BRANCH = 'b-1';

  it('is true only when every group of the lines has a delivered shipment', () => {
    expect(allGroupsDelivered([null, BRANCH], [null, BRANCH])).toBe(true);
  });

  it('is false while any group is still on its way', () => {
    expect(allGroupsDelivered([null, BRANCH], [null])).toBe(false);
  });

  it('is false for an order with no lines', () => {
    expect(allGroupsDelivered([], [])).toBe(false);
  });

  it('counts a branch once even when it has several lines', () => {
    expect(allGroupsDelivered([BRANCH, BRANCH], [BRANCH])).toBe(true);
  });
});
