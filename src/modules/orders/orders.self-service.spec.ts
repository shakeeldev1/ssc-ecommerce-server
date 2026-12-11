import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { OrderItemFulfillmentStatus } from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentMethod } from '@/modules/orders/enums/payment-method.enum';
import { OrdersService } from '@/modules/orders/orders.service';

const USER_ID = 'buyer-1';
const ORDER_ID = '5b1f3c2e-0a0a-4a4a-9b9b-111122223333';
const VENDOR_A_USER = 'vendor-user-a';
const VENDOR_B_USER = 'vendor-user-b';
const VENDOR_A = 'vendor-a';
const VENDOR_B = 'vendor-b';

interface FakeLine {
  id: string;
  orderId: string;
  vendorId: string | null;
  vendorAcceptedAt: Date | null;
  fulfillmentStatus: OrderItemFulfillmentStatus;
}

const line = (id: string, vendorId: string | null, accepted = false): FakeLine => ({
  id,
  orderId: ORDER_ID,
  vendorId,
  vendorAcceptedAt: accepted ? new Date('2026-12-01T09:00:00Z') : null,
  fulfillmentStatus: OrderItemFulfillmentStatus.PENDING,
});

const buildOrder = (
  overrides: Partial<{
    status: OrderStatus;
    paymentMethod: PaymentMethod;
    userId: string;
    items: FakeLine[];
  }> = {},
) => ({
  id: ORDER_ID,
  orderNumber: 'ORD-TEST-1',
  userId: USER_ID,
  status: OrderStatus.PENDING,
  paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
  paymentStatus: 'unpaid',
  items: [line('l1', VENDOR_A), line('l2', VENDOR_B)],
  ...overrides,
});

interface Harness {
  service: OrdersService;
  /** The order the repository returns for a lookup. Set to null to simulate a missing or foreign order. */
  lookup: { order: ReturnType<typeof buildOrder> | null };
  updateStatus: ReturnType<typeof vi.fn>;
  applyStatusChange: ReturnType<typeof vi.fn>;
}

/**
 * Builds the service with only what these methods touch. The order and its lines live in memory and
 * the transaction runs against them, so the tests check the rules rather than the SQL.
 */
const buildHarness = (order: ReturnType<typeof buildOrder>): Harness => {
  const lines = order.items;
  const lookup: Harness['lookup'] = { order };
  const em = {
    getRepository: (entity: { name: string }) => {
      if (entity.name === 'Order') {
        return { findOne: () => Promise.resolve(order) };
      }
      return {
        find: () => Promise.resolve(lines),
        update: (
          where: { vendorId: string; vendorAcceptedAt: null },
          values: { vendorAcceptedAt: Date },
        ) => {
          for (const item of lines) {
            if (item.vendorId === where.vendorId && item.vendorAcceptedAt === null) {
              item.vendorAcceptedAt = values.vendorAcceptedAt;
            }
          }
          return Promise.resolve({ affected: 1 });
        },
      };
    },
  };
  const updateStatus = vi.fn(() => Promise.resolve(order));
  const applyStatusChange = vi.fn((_em: unknown, _id: string, next: OrderStatus) => {
    order.status = next;
    return Promise.resolve(order);
  });
  const stub = {
    dataSource: {
      transaction: (work: (manager: unknown) => Promise<unknown>) => work(em),
    },
    ordersRepository: {
      findOne: () => Promise.resolve(lookup.order),
    },
    vendorsService: {
      getApprovedVendorIdForUser: (userId: string) =>
        Promise.resolve(userId === VENDOR_A_USER ? VENDOR_A : VENDOR_B),
    },
    findOrFail: () => Promise.resolve(order),
    updateStatus,
    applyStatusChange,
    notificationsService: { orderAcceptedByVendor: vi.fn(() => Promise.resolve()) },
  };
  const service = Object.assign(Object.create(OrdersService.prototype), stub) as OrdersService;
  return { service, lookup, updateStatus, applyStatusChange };
};

describe('customer cancel', () => {
  it('refuses an order that belongs to someone else, as if it did not exist', async () => {
    const h = buildHarness(buildOrder({ userId: 'someone-else' }));
    h.lookup.order = null;
    await expect(h.service.cancelByCustomer(USER_ID, ORDER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(h.updateStatus).not.toHaveBeenCalled();
  });

  it('refuses a shipped order', async () => {
    const order = buildOrder({ status: OrderStatus.SHIPPED });
    const h = buildHarness(order);
    await expect(h.service.cancelByCustomer(USER_ID, ORDER_ID)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(h.updateStatus).not.toHaveBeenCalled();
  });

  it('refuses when a line has already been dispatched, even on a processing order', () => {
    const order = buildOrder({
      status: OrderStatus.PROCESSING,
      items: [{ ...line('l1', VENDOR_A), fulfillmentStatus: OrderItemFulfillmentStatus.SHIPPED }],
    });
    const h = buildHarness(order);
    expect(h.service.isCustomerCancelable(order as never)).toBe(false);
  });

  it('reports cancelable for a pending order with nothing dispatched', () => {
    const order = buildOrder();
    const h = buildHarness(order);
    expect(h.service.isCustomerCancelable(order as never)).toBe(true);
  });

  it('cancels a pending order through the existing cancel path', async () => {
    const h = buildHarness(buildOrder());
    await h.service.cancelByCustomer(USER_ID, ORDER_ID);
    expect(h.updateStatus).toHaveBeenCalledWith(
      ORDER_ID,
      OrderStatus.CANCELLED,
      USER_ID,
      'Cancelled by customer',
      true,
      false,
    );
  });
});

describe('vendor acceptance on a cash-on-delivery order with two vendors', () => {
  it('vendor A accepts: A lines move on, B stays pending, the order does not change yet', async () => {
    const order = buildOrder();
    const h = buildHarness(order);

    await h.service.acceptOwnLines(VENDOR_A_USER, ORDER_ID);

    const [a, b] = order.items;
    expect(a.vendorAcceptedAt).not.toBeNull();
    expect(b.vendorAcceptedAt).toBeNull();
    expect(order.status).toBe(OrderStatus.PENDING);
    expect(h.applyStatusChange).not.toHaveBeenCalled();
  });

  it('the order is confirmed only after vendor B has also accepted', async () => {
    const order = buildOrder();
    const h = buildHarness(order);

    await h.service.acceptOwnLines(VENDOR_A_USER, ORDER_ID);
    await h.service.acceptOwnLines(VENDOR_B_USER, ORDER_ID);

    expect(order.items.every((item) => item.vendorAcceptedAt !== null)).toBe(true);
    expect(h.applyStatusChange).toHaveBeenCalledWith(
      expect.anything(),
      ORDER_ID,
      OrderStatus.CONFIRMED,
      VENDOR_B_USER,
      expect.any(String),
      true,
      false,
    );
  });

  it('a vendor with no lines in the order gets not-found, not a list of the order', async () => {
    const h = buildHarness(buildOrder({ items: [line('l1', VENDOR_A)] }));
    await expect(h.service.acceptOwnLines(VENDOR_B_USER, ORDER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses to accept a prepaid order, which is not waiting for acceptance', async () => {
    const h = buildHarness(buildOrder({ paymentMethod: PaymentMethod.ONLINE_STUB as never }));
    await expect(h.service.acceptOwnLines(VENDOR_A_USER, ORDER_ID)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('vendor reject', () => {
  it('a single-vendor order is cancelled through the existing cancel path, with stock released', async () => {
    const h = buildHarness(buildOrder({ items: [line('l1', VENDOR_A)] }));

    await h.service.rejectOwnOrder(VENDOR_A_USER, ORDER_ID, 'Out of stock');

    expect(h.updateStatus).toHaveBeenCalledWith(
      ORDER_ID,
      OrderStatus.CANCELLED,
      VENDOR_A_USER,
      'Rejected by vendor: Out of stock',
      true,
      false,
    );
  });

  it('a mixed order is not cancelled by one vendor, because that would cancel the other vendor sale', async () => {
    const h = buildHarness(buildOrder());
    await expect(h.service.rejectOwnOrder(VENDOR_A_USER, ORDER_ID)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(h.updateStatus).not.toHaveBeenCalled();
  });
});
