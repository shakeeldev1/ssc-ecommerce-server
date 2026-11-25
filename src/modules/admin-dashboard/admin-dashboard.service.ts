import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DAY_MS, pakistanDayStart } from '@/modules/orders/utils/pakistan-day.util';

export interface AdminDashboardSummary {
  ordersByStatus: Record<string, number>;
  productsByApproval: Record<string, number>;
  vendorsByStatus: Record<string, number>;
  lowStockCount: number;
  pendingReturns: number;
  /** Same definition as the finance net-revenue report: gross − refunds − commissions. */
  revenue: { today: number; month: number };
}

const CACHE_TTL_MS = 60_000;

/** The Pakistan calendar day (UTC+5) for a given instant, as YYYY-MM-DD. */
const pktDay = (instant: Date): string =>
  new Date(instant.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * Admin home summary. Every number is an aggregate computed in SQL, so the cost does not grow
 * with the number of products, orders or vendors. The result is cached for 60 seconds.
 */
@Injectable()
export class AdminDashboardService {
  private cache: { at: number; value: AdminDashboardSummary } | null = null;

  constructor(private readonly dataSource: DataSource) {}

  async summary(now: Date = new Date()): Promise<AdminDashboardSummary> {
    if (this.cache && now.getTime() - this.cache.at < CACHE_TTL_MS) {
      return this.cache.value;
    }

    const today = pktDay(now);
    const monthStart = `${today.slice(0, 7)}-01`;
    const tomorrowStart = new Date(pakistanDayStart(today).getTime() + DAY_MS);

    const [ordersByStatus, productsByApproval, vendorsByStatus, stock, returns, revenueToday, revenueMonth] =
      await Promise.all([
        this.groupCount('orders', 'status'),
        this.groupCount('products', 'approval_status'),
        this.groupCount('vendors', 'status'),
        this.dataSource.query(`
          SELECT COUNT(*)::int AS count
            FROM inventories i
            LEFT JOIN vendor_branches b ON b.id = i.branch_id
           WHERE i.available_quantity <= i.low_stock_threshold
             AND (i.branch_id IS NULL OR b.status = 'active')`),
        this.dataSource.query(
          `SELECT COUNT(*)::int AS count FROM return_requests WHERE status = 'requested'`,
        ),
        this.netRevenue(pakistanDayStart(today), new Date(tomorrowStart)),
        this.netRevenue(pakistanDayStart(monthStart), new Date(tomorrowStart)),
      ]);

    const value: AdminDashboardSummary = {
      ordersByStatus,
      productsByApproval,
      vendorsByStatus,
      lowStockCount: Number(stock[0]?.count ?? 0),
      pendingReturns: Number(returns[0]?.count ?? 0),
      revenue: { today: revenueToday, month: revenueMonth },
    };
    this.cache = { at: now.getTime(), value };
    return value;
  }

  /** Test helper and admin refresh: drop the cached summary. */
  clearCache(): void {
    this.cache = null;
  }

  private async groupCount(table: string, column: string): Promise<Record<string, number>> {
    const rows: { key: string; count: number }[] = await this.dataSource.query(
      `SELECT "${column}" AS key, COUNT(*)::int AS count FROM "${table}" GROUP BY "${column}"`,
    );
    return Object.fromEntries(rows.map((row) => [row.key, Number(row.count)]));
  }

  /**
   * Net revenue in [from, to): gross (non-cancelled retail and wholesale totals), minus refunds,
   * minus earned or held commission entries. Mirrors finance/net-revenue.service.ts.
   */
  private async netRevenue(from: Date, to: Date): Promise<number> {
    const [row] = await this.dataSource.query(
      `SELECT
         COALESCE((SELECT SUM(total_amount) FROM orders
                    WHERE status <> 'cancelled' AND created_at >= $1 AND created_at < $2), 0)
       + COALESCE((SELECT SUM(total_amount) FROM wholesale_orders
                    WHERE status <> 'cancelled' AND created_at >= $1 AND created_at < $2), 0)
       - COALESCE((SELECT SUM(amount) FROM refunds
                    WHERE created_at >= $1 AND created_at < $2), 0)
       - COALESCE((SELECT SUM(amount) FROM commission_entries
                    WHERE status IN ('earned', 'held') AND created_at >= $1 AND created_at < $2), 0)
         AS net`,
      [from, to],
    );
    return Math.round(Number(row?.net ?? 0) * 100) / 100;
  }
}
