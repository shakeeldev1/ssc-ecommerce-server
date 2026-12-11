import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentMethod } from '@/modules/orders/enums/payment-method.enum';

/** The part of an order line the acceptance rules look at. */
export interface AcceptanceLineFacts {
  vendorId: string | null;
  vendorAcceptedAt: Date | null;
}

/** A cash-on-delivery order waits for its vendors to accept it. Only pending orders are waiting. */
export const isAwaitingVendorAcceptance = (order: {
  status: OrderStatus;
  paymentMethod: PaymentMethod;
}): boolean =>
  order.status === OrderStatus.PENDING && order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY;

/** The lines a given vendor owns in this order. */
export const linesOwnedBy = <T extends AcceptanceLineFacts>(lines: readonly T[], vendorId: string): T[] =>
  lines.filter((line) => line.vendorId === vendorId);

/**
 * True when the order has vendor lines and every one of them has been accepted by its vendor.
 * Store-owned lines are not part of vendor acceptance (an admin confirms the store's own lines).
 */
export const allVendorLinesAccepted = (lines: readonly AcceptanceLineFacts[]): boolean => {
  const vendorLines = lines.filter((line) => line.vendorId !== null);
  return vendorLines.length > 0 && vendorLines.every((line) => line.vendorAcceptedAt !== null);
};

/** True when every line in the order belongs to this one vendor (so rejecting it cancels only their sale). */
export const onlyOwnedBy = (lines: readonly AcceptanceLineFacts[], vendorId: string): boolean =>
  lines.length > 0 && lines.every((line) => line.vendorId === vendorId);
