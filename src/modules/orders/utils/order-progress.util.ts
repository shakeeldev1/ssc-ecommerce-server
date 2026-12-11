import { OrderItemFulfillmentStatus } from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';

/** The normal flow a customer sees, in order. Cancelled and returned are shown as a separate branch. */
export const PROGRESS_FLOW = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
] as const;

export type ProgressFlowStatus = (typeof PROGRESS_FLOW)[number];

export interface ProgressStep {
  status: ProgressFlowStatus;
  state: 'done' | 'current' | 'upcoming';
  /** When the step happened. Null when it has not happened yet. */
  at: Date | null;
}

export interface ProgressLine {
  productName: string;
  quantity: number;
  fulfillmentStatus: OrderItemFulfillmentStatus;
  packedAt: Date | null;
  shippedAt: Date | null;
}

export interface ProgressShipment {
  shipmentNumber: string;
  courierName: string;
  trackingNumber: string | null;
  status: string;
}

/** One seller's part of the order: the store itself, or a vendor. */
export interface ProgressGroup {
  key: string;
  name: string;
  /** When the seller accepted its lines (cash on delivery). Null when not yet accepted or not needed. */
  acceptedAt: Date | null;
  lines: ProgressLine[];
  shipments: ProgressShipment[];
}

export interface OrderProgress {
  steps: ProgressStep[];
  /** Set when the order was cancelled or returned. The flow above then stops at the last step reached. */
  ended: { status: OrderStatus.CANCELLED | OrderStatus.RETURNED; at: Date | null } | null;
  groups: ProgressGroup[];
}

export interface ProgressInput {
  orderStatus: OrderStatus;
  placedAt: Date;
  storeName: string;
  history: { status: OrderStatus; createdAt: Date }[];
  items: {
    id: string;
    productName: string;
    quantity: number;
    vendorId: string | null;
    fulfillmentStatus: OrderItemFulfillmentStatus;
    vendorAcceptedAt: Date | null;
  }[];
  lineEvents: { orderItemId: string; status: OrderItemFulfillmentStatus; createdAt: Date }[];
  vendorNames: Map<string, string>;
  shipments: {
    vendorId: string | null;
    shipmentNumber: string;
    courierName: string;
    trackingNumber: string | null;
    status: string;
  }[];
}

const earliest = (dates: Date[]): Date | null =>
  dates.length === 0 ? null : new Date(Math.min(...dates.map((date) => date.getTime())));

/** Builds the progress view. Pure: all data is passed in, so it can be tested without a database. */
export const buildOrderProgress = (input: ProgressInput): OrderProgress => {
  const reachedAt = (status: ProgressFlowStatus): Date | null => {
    if (status === OrderStatus.PENDING) {
      return input.placedAt;
    }
    return earliest(input.history.filter((entry) => entry.status === status).map((entry) => entry.createdAt));
  };

  const times = PROGRESS_FLOW.map((status) => ({ status, at: reachedAt(status) }));
  const reached = times.filter((step) => step.at !== null);
  const lastReached = reached.length > 0 ? reached[reached.length - 1].status : null;

  const steps: ProgressStep[] = times.map(({ status, at }) => ({
    status,
    at,
    state: at === null ? 'upcoming' : status === lastReached ? 'current' : 'done',
  }));

  const endedEntry = [...input.history]
    .reverse()
    .find((entry) => entry.status === OrderStatus.CANCELLED || entry.status === OrderStatus.RETURNED);
  const ended =
    input.orderStatus === OrderStatus.CANCELLED || input.orderStatus === OrderStatus.RETURNED
      ? {
          status: input.orderStatus as OrderStatus.CANCELLED | OrderStatus.RETURNED,
          at: endedEntry?.createdAt ?? null,
        }
      : null;

  const eventsFor = (itemId: string, status: OrderItemFulfillmentStatus): Date | null =>
    earliest(input.lineEvents.filter((e) => e.orderItemId === itemId && e.status === status).map((e) => e.createdAt));

  const groupKey = (vendorId: string | null): string => vendorId ?? 'store';
  const keys = new Map<string, ProgressGroup>();
  const ensureGroup = (vendorId: string | null): ProgressGroup => {
    const key = groupKey(vendorId);
    let group = keys.get(key);
    if (!group) {
      group = {
        key,
        name: vendorId === null ? input.storeName : (input.vendorNames.get(vendorId) ?? input.storeName),
        acceptedAt: null,
        lines: [],
        shipments: [],
      };
      keys.set(key, group);
    }
    return group;
  };

  for (const item of input.items) {
    const group = ensureGroup(item.vendorId);
    group.lines.push({
      productName: item.productName,
      quantity: item.quantity,
      fulfillmentStatus: item.fulfillmentStatus,
      packedAt: eventsFor(item.id, OrderItemFulfillmentStatus.PACKED),
      shippedAt: eventsFor(item.id, OrderItemFulfillmentStatus.SHIPPED),
    });
    if (item.vendorAcceptedAt && (!group.acceptedAt || item.vendorAcceptedAt < group.acceptedAt)) {
      group.acceptedAt = item.vendorAcceptedAt;
    }
  }

  for (const shipment of input.shipments) {
    ensureGroup(shipment.vendorId).shipments.push({
      shipmentNumber: shipment.shipmentNumber,
      courierName: shipment.courierName,
      trackingNumber: shipment.trackingNumber,
      status: shipment.status,
    });
  }

  // The store's own lines first, then vendors by name, so every order reads the same way.
  const groups = [...keys.values()].sort((a, b) => {
    if (a.key === 'store') return -1;
    if (b.key === 'store') return 1;
    return a.name.localeCompare(b.name);
  });

  return { steps, ended, groups };
};
