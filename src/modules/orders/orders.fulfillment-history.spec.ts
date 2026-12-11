import { describe, expect, it, vi } from 'vitest';
import { OrderItemFulfillmentStatus } from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { OrdersService } from '@/modules/orders/orders.service';

const ORDER_ID = 'order-1';
const ITEM_ID = 'line-a';
const VENDOR_ID = 'vendor-a';

/**
 * Builds the service with only the collaborators a vendor's line move touches. Positional arguments
 * follow the OrdersService constructor: 1 ordersRepository, 2 orderItemsRepository, 8 vendorsService,
 * 19 dataSource, 20 auditLogService. Everything else is unused on this path.
 */
const buildService = () => {
  const history = { create: vi.fn((value: unknown) => value), save: vi.fn(async (value: unknown) => value) };
  const item = {
    id: ITEM_ID,
    orderId: ORDER_ID,
    vendorId: VENDOR_ID,
    fulfillmentStatus: OrderItemFulfillmentStatus.PENDING,
  };
  const ordersRepository = { findOneOrFail: vi.fn(async () => ({ id: ORDER_ID, status: OrderStatus.CONFIRMED })) };
  const orderItemsRepository = {
    findOne: vi.fn(async () => item),
    update: vi.fn(async () => ({ affected: 1 })),
    findOneByOrFail: vi.fn(async () => ({ ...item, fulfillmentStatus: OrderItemFulfillmentStatus.PACKED })),
  };
  const vendorsService = { getApprovedVendorIdForUser: vi.fn(async () => VENDOR_ID) };
  const dataSource = { getRepository: vi.fn(() => history) };
  const auditLogService = { record: vi.fn(async () => undefined) };
  const unused = {} as never;

  const args = [
    ordersRepository,
    orderItemsRepository,
    unused,
    unused,
    unused,
    unused,
    unused,
    vendorsService,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    dataSource,
    auditLogService,
  ];
  const service = new (OrdersService as unknown as new (...a: unknown[]) => OrdersService)(...args);
  return { service, history };
};

describe('vendor line fulfilment history', () => {
  it('writes one history row when a vendor packs a line', async () => {
    const { service, history } = buildService();

    await service.updateItemFulfillment('vendor-user', ORDER_ID, ITEM_ID, OrderItemFulfillmentStatus.PACKED);

    expect(history.create).toHaveBeenCalledWith({
      orderItemId: ITEM_ID,
      orderId: ORDER_ID,
      status: OrderItemFulfillmentStatus.PACKED,
      actorUserId: 'vendor-user',
    });
    expect(history.save).toHaveBeenCalledTimes(1);
  });

  it('writes no history row when the line update is refused by the conditional check', async () => {
    const { service, history } = buildService();
    const repos = (service as unknown as { orderItemsRepository: { update: () => Promise<{ affected: number }> } })
      .orderItemsRepository;
    repos.update = vi.fn(async () => ({ affected: 0 }));

    await expect(
      service.updateItemFulfillment('vendor-user', ORDER_ID, ITEM_ID, OrderItemFulfillmentStatus.PACKED),
    ).rejects.toThrow();

    expect(history.save).not.toHaveBeenCalled();
  });
});
