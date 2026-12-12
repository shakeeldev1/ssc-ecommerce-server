import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { OrderDeletionService } from '@/modules/orders/order-deletion.service';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';

const actor = { id: 'admin-1', role: UserRole.SUPER_ADMIN } as unknown as AuthenticatedUser;

/** A fake EntityManager whose counts and finds come from the given answers. */
const makeManager = (answers: { counts?: Record<string, number>; lines?: unknown[] }) => {
  const count = vi.fn(async (entity: { name: string }) => answers.counts?.[entity.name] ?? 0);
  const find = vi.fn(async () => answers.lines ?? []);
  const deleteFn = vi.fn(async () => ({ affected: 1 }));
  return { count, find, delete: deleteFn };
};

const setup = (order: { status: OrderStatus; items?: { id: string }[] }, manager: ReturnType<typeof makeManager>) => {
  const orderRepo = { findOne: vi.fn(async () => ({ orderNumber: 'SS-1', items: [{ id: 'item-1' }], ...order })) };
  const dataSource = {
    getRepository: vi.fn(() => orderRepo),
    manager: manager,
    transaction: vi.fn(async (cb: (em: unknown) => Promise<unknown>) => cb(manager)),
  };
  const ordersService = { updateStatusByAdmin: vi.fn(async () => ({})) };
  const auditLogService = { record: vi.fn(async () => undefined) };
  const service = new OrderDeletionService(
    dataSource as never,
    ordersService as never,
    auditLogService as never,
  );
  return { service, ordersService, auditLogService, manager, dataSource };
};

describe('OrderDeletionService.deleteOrder', () => {
  it('refuses a delivered order and changes nothing', async () => {
    const manager = makeManager({});
    const { service, ordersService } = setup({ status: OrderStatus.DELIVERED }, manager);
    await expect(service.deleteOrder('order-1', actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(ordersService.updateStatusByAdmin).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('refuses an order that has a courier shipment', async () => {
    const manager = makeManager({ counts: { Shipment: 1 } });
    const { service, ordersService } = setup({ status: OrderStatus.PENDING }, manager);
    await expect(service.deleteOrder('order-1', actor)).rejects.toThrow(/courier shipment/);
    expect(ordersService.updateStatusByAdmin).not.toHaveBeenCalled();
  });

  it('refuses when commission was already paid out', async () => {
    const manager = makeManager({ lines: [{ id: 'line-1', status: 'paid' }] });
    const { service, ordersService } = setup({ status: OrderStatus.CANCELLED }, manager);
    await expect(service.deleteOrder('order-1', actor)).rejects.toThrow(/already been requested or paid/);
    expect(ordersService.updateStatusByAdmin).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('refuses when commission was already sent to the card system', async () => {
    const manager = makeManager({
      lines: [{ id: 'line-1', status: 'accrued' }],
      counts: { CommissionOutboxEvent: 1 },
    });
    const { service, ordersService } = setup({ status: OrderStatus.CANCELLED }, manager);
    await expect(service.deleteOrder('order-1', actor)).rejects.toThrow(/card system/);
    expect(ordersService.updateStatusByAdmin).not.toHaveBeenCalled();
  });

  it('cancels an open order first, then deletes it and writes an audit entry', async () => {
    const manager = makeManager({ lines: [] });
    const { service, ordersService, auditLogService } = setup({ status: OrderStatus.PENDING }, manager);
    await service.deleteOrder('order-1', actor);

    expect(ordersService.updateStatusByAdmin).toHaveBeenCalledWith(
      'order-1',
      OrderStatus.CANCELLED,
      'admin-1',
      'Deleted by admin (test data)',
    );
    expect(manager.delete).toHaveBeenCalled();
    expect(auditLogService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'order.deleted', entityId: 'order-1' }),
    );
  });

  it('refuses when a vendor payable adjustment exists, whatever its status', async () => {
    const manager = makeManager({ counts: { VendorPayableAdjustment: 1 } });
    const { service, ordersService } = setup({ status: OrderStatus.PENDING }, manager);
    await expect(service.deleteOrder('order-1', actor)).rejects.toThrow(/payable adjustment/);
    expect(ordersService.updateStatusByAdmin).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('tells the admin the order was cancelled when the delete itself fails', async () => {
    const manager = makeManager({});
    const { service, dataSource } = setup({ status: OrderStatus.PENDING }, manager);
    dataSource.transaction.mockRejectedValueOnce(new Error('db down'));
    await expect(service.deleteOrder('order-1', actor)).rejects.toThrow(/was cancelled, but it could not be deleted/);
  });

  it('does not cancel again an order that is already cancelled', async () => {
    const manager = makeManager({});
    const { service, ordersService } = setup({ status: OrderStatus.CANCELLED }, manager);
    await service.deleteOrder('order-1', actor);
    expect(ordersService.updateStatusByAdmin).not.toHaveBeenCalled();
    expect(manager.delete).toHaveBeenCalled();
  });
});
