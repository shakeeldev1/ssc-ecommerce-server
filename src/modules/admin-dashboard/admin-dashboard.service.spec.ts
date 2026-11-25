import { describe, expect, it, vi } from 'vitest';
import { AdminDashboardService } from '@/modules/admin-dashboard/admin-dashboard.service';

// Admin summary (S1): every number is an SQL aggregate, the shape is fixed, and the result is
// cached for 60 seconds.

const buildService = () => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('FROM "orders"')) return [{ key: 'pending', count: 4 }, { key: 'delivered', count: 9 }];
    if (sql.includes('FROM "products"')) return [{ key: 'approved', count: 120 }, { key: 'pending', count: 15 }];
    if (sql.includes('FROM "vendors"')) return [{ key: 'approved', count: 30 }];
    if (sql.includes('FROM inventories')) return [{ count: 6 }];
    if (sql.includes('FROM return_requests')) return [{ count: 2 }];
    if (sql.includes('COALESCE')) return [{ net: '1500.505' }];
    return [];
  });
  return { service: new AdminDashboardService({ query } as never), query };
};

describe('AdminDashboardService.summary', () => {
  it('returns the agreed shape with SQL aggregates', async () => {
    const { service } = buildService();

    const summary = await service.summary(new Date('2026-11-25T06:00:00Z'));

    expect(summary.ordersByStatus).toEqual({ pending: 4, delivered: 9 });
    expect(summary.productsByApproval).toEqual({ approved: 120, pending: 15 });
    expect(summary.vendorsByStatus).toEqual({ approved: 30 });
    expect(summary.lowStockCount).toBe(6);
    expect(summary.pendingReturns).toBe(2);
    expect(summary.revenue).toEqual({ today: 1500.51, month: 1500.51 });
  });

  it('serves the cached summary for 60 seconds, then recomputes', async () => {
    const { service, query } = buildService();
    const first = new Date('2026-11-25T06:00:00Z');

    await service.summary(first);
    const callsAfterFirst = query.mock.calls.length;
    await service.summary(new Date(first.getTime() + 30_000));
    expect(query.mock.calls.length).toBe(callsAfterFirst);

    await service.summary(new Date(first.getTime() + 61_000));
    expect(query.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });
});
