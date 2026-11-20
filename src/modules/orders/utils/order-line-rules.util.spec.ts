import { describe, expect, it } from 'vitest';
import { OrderItemFulfillmentStatus } from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import {
  adminMoveBlockReason,
  allLinesShipped,
  hasVendorLines,
  type OrderLineFacts,
} from '@/modules/orders/utils/order-line-rules.util';

const VENDOR_ID = '1a2b3c4d-0000-4000-8000-00000000000a';

const storeLine = (
  fulfillmentStatus: OrderItemFulfillmentStatus = OrderItemFulfillmentStatus.PENDING,
): OrderLineFacts => ({ vendorId: null, fulfillmentStatus });

const vendorLine = (
  fulfillmentStatus: OrderItemFulfillmentStatus = OrderItemFulfillmentStatus.PENDING,
): OrderLineFacts => ({ vendorId: VENDOR_ID, fulfillmentStatus });

const SHIPPED = OrderItemFulfillmentStatus.SHIPPED;

describe('hasVendorLines', () => {
  it('is false for a store-only order and true once one vendor line is present', () => {
    expect(hasVendorLines([storeLine(), storeLine()])).toBe(false);
    expect(hasVendorLines([storeLine(), vendorLine()])).toBe(true);
    expect(hasVendorLines([vendorLine()])).toBe(true);
  });
});

describe('allLinesShipped', () => {
  it('needs every line shipped and never passes an empty order', () => {
    expect(allLinesShipped([])).toBe(false);
    expect(allLinesShipped([storeLine(SHIPPED), vendorLine(SHIPPED)])).toBe(true);
    expect(
      allLinesShipped([storeLine(SHIPPED), vendorLine(OrderItemFulfillmentStatus.PACKED)]),
    ).toBe(false);
  });
});

describe('adminMoveBlockReason', () => {
  const mixed = [storeLine(), vendorLine()];

  it('leaves store-only orders to the whole-order flow', () => {
    const storeOnly = [storeLine()];
    expect(adminMoveBlockReason(OrderStatus.CONFIRMED, OrderStatus.SHIPPED, storeOnly)).toBeNull();
    expect(adminMoveBlockReason(OrderStatus.PROCESSING, OrderStatus.SHIPPED, storeOnly)).toBeNull();
  });

  it('allows confirming, starting processing, cancelling and marking delivered on mixed orders', () => {
    expect(adminMoveBlockReason(OrderStatus.PENDING, OrderStatus.CONFIRMED, mixed)).toBeNull();
    expect(adminMoveBlockReason(OrderStatus.CONFIRMED, OrderStatus.PROCESSING, mixed)).toBeNull();
    expect(adminMoveBlockReason(OrderStatus.PROCESSING, OrderStatus.CANCELLED, mixed)).toBeNull();
    expect(adminMoveBlockReason(OrderStatus.SHIPPED, OrderStatus.DELIVERED, mixed)).toBeNull();
  });

  it('never lets an admin set shipped by hand on mixed orders', () => {
    const reason = adminMoveBlockReason(OrderStatus.PROCESSING, OrderStatus.SHIPPED, mixed);
    expect(reason).toContain('ships automatically');
  });

  it('blocks other moves on mixed orders with a reason naming the vendor', () => {
    const reason = adminMoveBlockReason(OrderStatus.CONFIRMED, OrderStatus.DELIVERED, mixed);
    expect(reason).toContain('cannot move from confirmed to delivered');
    expect(reason).toContain('Vendors pack and dispatch');
  });

  it('applies the same rules to vendor-only orders', () => {
    const vendorOnly = [vendorLine()];
    expect(
      adminMoveBlockReason(OrderStatus.PROCESSING, OrderStatus.SHIPPED, vendorOnly),
    ).not.toBeNull();
    expect(
      adminMoveBlockReason(OrderStatus.PROCESSING, OrderStatus.CANCELLED, vendorOnly),
    ).toBeNull();
  });
});
