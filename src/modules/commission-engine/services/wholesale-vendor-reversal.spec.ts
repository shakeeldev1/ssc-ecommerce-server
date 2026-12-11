import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { VendorCommissionService } from './vendor-commission.service';

type Route = (sql: string) => unknown[] | undefined;

/** A transaction manager whose queries are answered by the first matching route (SQL text). */
const buildService = (...routes: Route[]) => {
  const query = vi.fn(async (sql: string) => {
    for (const route of routes) {
      const rows = route(sql);
      if (rows) return rows;
    }
    return [];
  });
  const em = { query };
  const dataSource = { transaction: async (cb: (manager: typeof em) => unknown) => cb(em) };
  return { service: new VendorCommissionService(dataSource as never), query, em: em as never as EntityManager };
};

const insertsIntoAdjustments = (query: ReturnType<typeof vi.fn>) =>
  query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO vendor_payable_adjustments'));

describe('wholesale vendor payables reverse like retail (M5)', () => {
  it('a return on a paid wholesale line adjusts through wholesale_order_item_id', async () => {
    const { service, query, em } = buildService(
      (sql) =>
        sql.includes('FROM wholesale_order_items WHERE id = $1')
          ? [{ id: 'wl1', vendor_id: 'v1', payout_status: 'paid', vendor_payable_amount: '500' }]
          : undefined,
      (sql) => (sql.includes('AS released') ? [{ released: '0' }] : undefined),
    );

    await service.reverseOrderItemUnits(
      em,
      { orderItemId: 'wl1', units: 1, lineUnits: 2, returnedUnitsBefore: 0, channel: 'wholesale' },
    );

    const inserts = insertsIntoAdjustments(query);
    expect(inserts).toHaveLength(1);
    expect(String(inserts[0][0])).toContain('wholesale_order_item_id');
    expect(inserts[0][1]).toEqual(['v1', 'wl1', -250]);
  });

  it('reversing a paid retail line again releases nothing more when it is already fully released', async () => {
    const { service, query, em } = buildService(
      (sql) =>
        sql.includes('FROM order_items') && sql.includes('WHERE order_id = $1')
          ? [{ id: 'oi1', vendor_id: 'v1', payout_status: 'paid', vendor_payable_amount: '500' }]
          : undefined,
      (sql) => (sql.includes('AS released') ? [{ released: '-500' }] : undefined),
    );

    await service.reverseOrderItems(em, 'order-1', ['oi1']);

    expect(insertsIntoAdjustments(query)).toHaveLength(0);
  });

  it('cancelling an order marks its unpaid wholesale lines reversed in the wholesale table', async () => {
    const { service, query, em } = buildService((sql) =>
      sql.includes('FROM wholesale_order_items') && sql.includes('WHERE order_id = $1')
        ? [{ id: 'wl1', vendor_id: 'v1', payout_status: 'unpaid', vendor_payable_amount: '500' }]
        : undefined,
    );

    await service.reverseItemsForOrder(em, 'wholesale-order-1');

    const updates = query.mock.calls.map(([sql]) => String(sql));
    expect(updates.some((sql) => sql.startsWith('UPDATE wholesale_order_items SET payout_status'))).toBe(true);
  });
});
