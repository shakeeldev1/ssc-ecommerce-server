import { OrderItemFulfillmentStatus } from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';

/** The part of an order line the ownership rules look at. */
export interface OrderLineFacts {
  /** The vendor that owns the line. Null for store-owned lines. */
  vendorId: string | null;
  fulfillmentStatus: OrderItemFulfillmentStatus;
}

/**
 * An order with at least one vendor line is run line by line. Vendors pack and dispatch their own
 * lines, and the store packs its own lines. The order ships when every line has shipped.
 */
export const hasVendorLines = (lines: readonly OrderLineFacts[]): boolean =>
  lines.some((line) => line.vendorId !== null);

/** True when every line has been dispatched. An order with no lines is never shipped. */
export const allLinesShipped = (lines: readonly OrderLineFacts[]): boolean =>
  lines.length > 0 &&
  lines.every((line) => line.fulfillmentStatus === OrderItemFulfillmentStatus.SHIPPED);

/**
 * Status moves an admin may make on an order that has vendor lines. Shipping is never set by hand
 * on these orders: it happens when every line has shipped. Returns go through the returns flow.
 */
const MIXED_ORDER_ADMIN_MOVES: Readonly<Partial<Record<OrderStatus, readonly OrderStatus[]>>> = {
  [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.CONFIRMED]: [OrderStatus.PROCESSING, OrderStatus.CANCELLED],
  [OrderStatus.PROCESSING]: [OrderStatus.CANCELLED],
  [OrderStatus.SHIPPED]: [OrderStatus.DELIVERED],
};

/**
 * Why an admin may not make this status move, or null when it is allowed. Orders with only store
 * lines keep the whole-order flow, so they are never blocked here.
 */
export const adminMoveBlockReason = (
  current: OrderStatus,
  next: OrderStatus,
  lines: readonly OrderLineFacts[],
): string | null => {
  if (!hasVendorLines(lines)) return null;
  if ((MIXED_ORDER_ADMIN_MOVES[current] ?? []).includes(next)) return null;
  if (next === OrderStatus.SHIPPED) {
    return 'This order ships automatically once every line has shipped. Vendors mark their own lines, and you mark store lines.';
  }
  return `An order with vendor lines cannot move from ${current} to ${next}. Vendors pack and dispatch their own lines.`;
};
