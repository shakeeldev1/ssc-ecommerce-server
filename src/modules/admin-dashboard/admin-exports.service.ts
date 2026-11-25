import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { csvHeader, csvRow, CsvColumn } from '@/common/utils/csv.util';
import { ListOrdersQueryDto } from '@/modules/orders/dto/list-orders-query.dto';
import { DAY_MS, pakistanDayStart } from '@/modules/orders/utils/pakistan-day.util';
import { ListProductsQueryDto } from '@/modules/catalog/dto/list-products-query.dto';

/** Rows fetched per round trip. Memory stays flat however large the table is. */
const BATCH_SIZE = 500;
const FIRST_KEY = '00000000-0000-0000-0000-000000000000';

interface ProductExportRow {
  id: string;
  name: string;
  slug: string;
  approval_status: string;
  is_active: boolean;
  min_price: string | null;
  created_at: Date;
  vendor: string | null;
  category: string | null;
}

interface OrderExportRow {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  total_amount: string;
  created_at: Date;
}

const PRODUCT_COLUMNS: CsvColumn<ProductExportRow>[] = [
  { header: 'Product ID', value: (r) => r.id },
  { header: 'Name', value: (r) => r.name },
  { header: 'Slug', value: (r) => r.slug },
  { header: 'Category', value: (r) => r.category },
  { header: 'Vendor', value: (r) => r.vendor ?? 'Store' },
  { header: 'Approval', value: (r) => r.approval_status },
  { header: 'Active', value: (r) => (r.is_active ? 'yes' : 'no') },
  { header: 'Lowest price (PKR)', value: (r) => r.min_price },
  { header: 'Created', value: (r) => new Date(r.created_at).toISOString() },
];

const ORDER_COLUMNS: CsvColumn<OrderExportRow>[] = [
  { header: 'Order ID', value: (r) => r.id },
  { header: 'Order number', value: (r) => r.order_number },
  { header: 'Created', value: (r) => new Date(r.created_at).toISOString() },
  { header: 'Status', value: (r) => r.status },
  { header: 'Payment status', value: (r) => r.payment_status },
  { header: 'Total (PKR)', value: (r) => r.total_amount },
];

/** Escapes LIKE wildcards so a search term is matched literally. */
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Streams admin exports as CSV. Rows are read in batches keyed by primary id and written to the
 * response as they arrive, so a 100,000-row export never sits in memory.
 */
@Injectable()
export class AdminExportsService {
  constructor(private readonly dataSource: DataSource) {}

  async streamProducts(query: ListProductsQueryDto, res: Response): Promise<void> {
    this.startCsv(res, 'products.csv', PRODUCT_COLUMNS);

    const term = (query.q ?? query.search)?.trim();
    let lastId = FIRST_KEY;
    for (;;) {
      const params: unknown[] = [lastId];
      const where = ['p.id > $1'];
      if (query.approvalStatus) {
        params.push(query.approvalStatus);
        where.push(`p.approval_status = $${params.length}`);
      }
      if (query.isActive !== undefined) {
        params.push(query.isActive);
        where.push(`p.is_active = $${params.length}`);
      }
      if (query.vendorId) {
        params.push(query.vendorId);
        where.push(`p.vendor_id = $${params.length}`);
      }
      if (query.categoryId) {
        params.push(query.categoryId);
        where.push(`p.category_id = $${params.length}`);
      }
      if (term) {
        params.push(`%${escapeLike(term)}%`);
        where.push(`p.name ILIKE $${params.length}`);
      }

      const rows: ProductExportRow[] = await this.dataSource.query(
        `SELECT p.id, p.name, p.slug, p.approval_status, p.is_active, p.min_price, p.created_at,
                v.business_name AS vendor, c.name AS category
           FROM products p
           LEFT JOIN vendors v ON v.id = p.vendor_id
           LEFT JOIN categories c ON c.id = p.category_id
          WHERE ${where.join(' AND ')}
          ORDER BY p.id
          LIMIT ${BATCH_SIZE}`,
        params,
      );
      if (rows.length === 0) break;
      for (const row of rows) res.write(`${csvRow(row, PRODUCT_COLUMNS)}\r\n`);
      lastId = rows[rows.length - 1].id;
      if (rows.length < BATCH_SIZE) break;
    }
    res.end();
  }

  async streamOrders(query: ListOrdersQueryDto, res: Response): Promise<void> {
    this.startCsv(res, 'orders.csv', ORDER_COLUMNS);

    let lastId = FIRST_KEY;
    for (;;) {
      const params: unknown[] = [lastId];
      const where = ['o.id > $1'];
      if (query.status) {
        params.push(query.status);
        where.push(`o.status = $${params.length}`);
      }
      if (query.paymentStatus) {
        params.push(query.paymentStatus);
        where.push(`o.payment_status = $${params.length}`);
      }
      // Dates are Pakistan calendar days, as in the order lists.
      if (query.from) {
        params.push(pakistanDayStart(query.from));
        where.push(`o.created_at >= $${params.length}`);
      }
      if (query.to) {
        params.push(new Date(pakistanDayStart(query.to).getTime() + DAY_MS));
        where.push(`o.created_at < $${params.length}`);
      }

      const rows: OrderExportRow[] = await this.dataSource.query(
        `SELECT o.id, o.order_number, o.status, o.payment_status, o.total_amount, o.created_at
           FROM orders o
          WHERE ${where.join(' AND ')}
          ORDER BY o.id
          LIMIT ${BATCH_SIZE}`,
        params,
      );
      if (rows.length === 0) break;
      for (const row of rows) res.write(`${csvRow(row, ORDER_COLUMNS)}\r\n`);
      lastId = rows[rows.length - 1].id;
      if (rows.length < BATCH_SIZE) break;
    }
    res.end();
  }

  private startCsv<T>(res: Response, filename: string, columns: CsvColumn<T>[]): void {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.write(`${csvHeader(columns)}\r\n`);
  }
}
