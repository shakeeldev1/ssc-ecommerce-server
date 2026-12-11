import { NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';
import { OrdersService } from '@/modules/orders/orders.service';

const CREATED = new Date('2026-11-01T10:00:00.000Z');
const CONFIRMED_AT = new Date('2026-11-02T10:00:00.000Z');
const UPDATED = new Date('2026-11-02T12:00:00.000Z');
const ORDER_NUMBER = 'ORD-M5F3K2-A1B2C3';
const USER_ID = '7c2d4e6f-1a1a-4b2b-8c8c-444455556666';
const ORDER_ID = '5b1f3c2e-0a0a-4a4a-9b9b-111122223333';

const buildOrder = () => ({
  id: ORDER_ID,
  orderNumber: ORDER_NUMBER,
  userId: USER_ID,
  status: OrderStatus.CONFIRMED,
  paymentStatus: PaymentStatus.UNPAID,
  shippingAddress: {
    fullName: 'Ali Raza',
    phone: '03001234567',
    line1: 'House 1, Street 2',
    city: 'Lahore',
    state: 'Punjab',
    postalCode: '54000',
    country: 'Pakistan',
  },
  subtotal: 1200,
  totalAmount: 1200,
  couponCode: 'SECRETCODE',
  campaignCode: 'AFFILIATE1',
  createdAt: CREATED,
  updatedAt: UPDATED,
  items: [
    { quantity: 2, unitPrice: 500, lineTotal: 1000, productName: 'Notebook', sku: 'NB-1' },
    { quantity: 1, unitPrice: 200, lineTotal: 200, productName: 'Pen', sku: 'PN-1' },
  ],
  statusHistory: [
    {
      status: OrderStatus.CONFIRMED,
      note: 'Admin note: call buyer',
      actorUserId: 'staff-1',
      createdAt: CONFIRMED_AT,
    },
    {
      status: OrderStatus.PENDING,
      note: 'Order placed',
      actorUserId: 'buyer-1',
      createdAt: CREATED,
    },
  ],
});

type Order = ReturnType<typeof buildOrder>;

/** Builds the service with only the two repositories tracking touches; everything else is unused. */
const buildService = (order: Order | null, email = 'Buyer@Example.com'): OrdersService => {
  const ordersRepository = {
    findOne: ({ where }: { where: { orderNumber: string } }) =>
      Promise.resolve(order && where.orderNumber === order.orderNumber ? order : null),
  };
  const usersRepository = {
    findOne: () => Promise.resolve({ email }),
  };
  const unused = {} as never;
  // Progress reads its rows through dataSource.query; no rows is enough for these tests.
  const dataSourceStub = { query: () => Promise.resolve([]) };
  const configStub = { get: () => ({ storeName: 'SS Store' }) };
  return new OrdersService(
    ordersRepository as never,
    unused,
    unused,
    unused,
    unused,
    unused,
    usersRepository as never,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused, // refundsService (argument 21 of the constructor)
    unused,
    unused,
    unused,
    configStub as never,
    dataSourceStub as never,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
  );
};

const captureError = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the promise to reject');
};

describe('OrdersService.trackOrder', () => {
  it('matches the customer email case-insensitively and returns the tracking view', async () => {
    const service = buildService(buildOrder());

    const view = await service.trackOrder(ORDER_NUMBER, 'buyer@example.COM');

    expect(view).toEqual({
      orderNumber: ORDER_NUMBER,
      status: OrderStatus.CONFIRMED,
      paymentStatus: PaymentStatus.UNPAID,
      placedAt: CREATED,
      updatedAt: UPDATED,
      itemCount: 3,
      timeline: [
        { status: OrderStatus.PENDING, at: CREATED },
        { status: OrderStatus.CONFIRMED, at: CONFIRMED_AT },
      ],
      progress: expect.any(Object),
    });
  });

  it('matches the shipping phone by digits only and accepts a lower-case order number', async () => {
    const service = buildService(buildOrder());

    const view = await service.trackOrder('ord-m5f3k2-a1b2c3', '+92 300-123 4567');

    expect(view.orderNumber).toBe(ORDER_NUMBER);
  });

  it('returns the generic 404 when the contact does not match', async () => {
    const service = buildService(buildOrder());

    const error = await captureError(service.trackOrder(ORDER_NUMBER, 'wrong@example.com'));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as NotFoundException).message).toBe('No order matches the details you entered');
  });

  it('returns the same generic 404 when the order does not exist', async () => {
    const unknown = await captureError(
      buildService(null).trackOrder('ORD-NOPE-000000', 'buyer@example.com'),
    );
    const mismatch = await captureError(
      buildService(buildOrder()).trackOrder(ORDER_NUMBER, 'wrong@example.com'),
    );

    expect(unknown).toBeInstanceOf(NotFoundException);
    expect((unknown as NotFoundException).getStatus()).toBe(
      (mismatch as NotFoundException).getStatus(),
    );
    expect((unknown as NotFoundException).message).toBe((mismatch as NotFoundException).message);
  });

  it('exposes no personal, price, note or internal fields', async () => {
    const service = buildService(buildOrder());

    const view = await service.trackOrder(ORDER_NUMBER, 'buyer@example.com');
    const serialised = JSON.stringify(view);

    expect(Object.keys(view).sort()).toEqual(
      [
        'itemCount',
        'orderNumber',
        'paymentStatus',
        'placedAt',
        'progress',
        'status',
        'timeline',
        'updatedAt',
      ].sort(),
    );
    for (const forbidden of [
      'Buyer@Example.com',
      'buyer@example.com',
      '03001234567',
      'Ali Raza',
      'House 1',
      'Lahore',
      'SECRETCODE',
      'AFFILIATE1',
      'Admin note',
      'staff-1',
      'buyer-1',
      USER_ID,
      ORDER_ID,
      'subtotal',
      'totalAmount',
      'unitPrice',
    ]) {
      expect(serialised).not.toContain(forbidden);
    }
    for (const entry of view.timeline) {
      expect(Object.keys(entry).sort()).toEqual(['at', 'status']);
    }
  });

  it('falls back to a single timeline entry when there is no status history', async () => {
    const service = buildService({ ...buildOrder(), statusHistory: [] });

    const view = await service.trackOrder(ORDER_NUMBER, 'buyer@example.com');

    expect(view.timeline).toEqual([{ status: OrderStatus.CONFIRMED, at: UPDATED }]);
  });
});
