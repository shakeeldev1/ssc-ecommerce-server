import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';

export interface TrackedOrderTimelineEntry {
  status: OrderStatus;
  at: Date;
}

/**
 * What a public order-tracking lookup may reveal. Deliberately free of names, contact details,
 * addresses, prices, notes, and user or internal ids.
 */
export interface TrackedOrderView {
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  placedAt: Date;
  updatedAt: Date;
  itemCount: number;
  timeline: TrackedOrderTimelineEntry[];
}
