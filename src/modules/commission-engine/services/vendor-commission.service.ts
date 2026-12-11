import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { roundMoney } from '@/common/money/round-money';
import { amountForReturn } from '@/modules/returns/utils/partial-return.util';
import type { VendorBankChange } from '@/modules/vendors/interfaces/vendor-bank-change.interface';
import { isBankChangePending } from '@/modules/vendors/utils/bank-change.util';
import { CommissionPayoutRequest } from '../entities/commission-payout-request.entity';
import type { PayoutRequestStatus } from '../entities/commission-payout-request.entity';
import { VendorPayableAdjustment } from '../entities/vendor-payable-adjustment.entity';

export interface VendorCommissionSummary {
  listedTotal: number;
  cardDiscountTotal: number;
  commissionTotal: number;
  payable: number;
  requested: number;
  paid: number;
  currency: 'PKR';
}

export interface VendorCommissionLineView {
  id: string;
  orderNumber: string;
  productName: string;
  quantity: number;
  listedAmount: number;
  cardDiscountAmount: number;
  commissionAmount: number;
  vendorPayable: number | null;
  payoutStatus: string;
  createdAt: Date;
}

export interface PayoutRequestView {
  id: string;
  beneficiaryType: string;
  beneficiaryId: string;
  beneficiaryName: string | null;
  status: PayoutRequestStatus;
  amount: number;
  requestedAt: Date;
  decidedAt: Date | null;
  reference: string | null;
  proofUrl: string | null;
  rejectionReason: string | null;
  paidAt: Date | null;
}

export const toPayoutRequestView = (
  request: CommissionPayoutRequest,
  beneficiaryName: string | null = null,
): PayoutRequestView => ({
  id: request.id,
  beneficiaryType: request.beneficiaryType,
  beneficiaryId: request.beneficiaryId,
  beneficiaryName,
  status: request.status,
  amount: request.amount,
  requestedAt: request.requestedAt,
  decidedAt: request.decidedAt,
  reference: request.reference,
  proofUrl: request.proofUrl,
  rejectionReason: request.rejectionReason,
  paidAt: request.paidAt,
});

/**
 * Vendor side of the commission engine (design 16.6): summary, per-line history, payout requests,
 * and reversals of order lines whose payable is already requested or paid.
 */
@Injectable()
export class VendorCommissionService {
  constructor(private readonly dataSource: DataSource) {}

  async vendorIdFor(userId: string, em?: EntityManager): Promise<string> {
    const runner = em ?? this.dataSource.manager;
    const rows: { id: string }[] = await runner.query('SELECT id FROM vendors WHERE user_id = $1', [
      userId,
    ]);
    if (!rows[0]) {
      throw new NotFoundException('No vendor account found');
    }
    return rows[0].id;
  }

  async summary(userId: string): Promise<VendorCommissionSummary> {
    const vendorId = await this.vendorIdFor(userId);
    const [totals] = await this.dataSource.query(
      `SELECT
         COALESCE(SUM(oi.listed_amount) FILTER (WHERE oi.payout_status <> 'reversed'), 0) AS listed,
         COALESCE(SUM(oi.vendor_card_discount_amount) FILTER (WHERE oi.payout_status <> 'reversed'), 0) AS card_discount,
         COALESCE(SUM(oi.commission_amount) FILTER (WHERE oi.payout_status <> 'reversed'), 0) AS commission,
         COALESCE(SUM(oi.vendor_payable_amount) FILTER (WHERE oi.payout_status = 'unpaid' AND o.status = 'delivered'), 0) AS payable_lines,
         COALESCE(SUM(oi.vendor_payable_amount) FILTER (WHERE oi.payout_status = 'requested'), 0) AS requested_lines,
         COALESCE(SUM(oi.vendor_payable_amount) FILTER (WHERE oi.payout_status = 'paid'), 0) AS paid_lines
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.vendor_id = $1`,
      [vendorId],
    );
    const [adjustments] = await this.dataSource.query(
      `SELECT
         COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0) AS pending,
         COALESCE(SUM(amount) FILTER (WHERE status = 'applied'), 0) AS applied,
         COALESCE(SUM(amount) FILTER (WHERE status = 'final'), 0) AS final
       FROM vendor_payable_adjustments
       WHERE vendor_id = $1`,
      [vendorId],
    );
    // `payable` is the raw figure. It can be negative only through a pending reversal adjustment; a
    // payout request is refused unless the balance is positive (requestPayout).
    return {
      listedTotal: roundMoney(Number(totals.listed)),
      cardDiscountTotal: roundMoney(Number(totals.card_discount)),
      commissionTotal: roundMoney(Number(totals.commission)),
      payable: roundMoney(Number(totals.payable_lines) + Number(adjustments.pending)),
      requested: roundMoney(Number(totals.requested_lines) + Number(adjustments.applied)),
      paid: roundMoney(Number(totals.paid_lines) + Number(adjustments.final)),
      currency: 'PKR',
    };
  }

  async lines(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{ items: VendorCommissionLineView[]; total: number; page: number; limit: number }> {
    const vendorId = await this.vendorIdFor(userId);
    const rows: {
      id: string;
      orderNumber: string;
      productName: string;
      quantity: number;
      listedAmount: string | null;
      cardDiscountAmount: string;
      commissionAmount: string;
      vendorPayable: string | null;
      payoutStatus: string;
      createdAt: Date;
    }[] = await this.dataSource.query(
      `SELECT oi.id, o.order_number AS "orderNumber", oi.product_name AS "productName",
              oi.quantity, oi.listed_amount AS "listedAmount",
              oi.vendor_card_discount_amount AS "cardDiscountAmount",
              oi.commission_amount AS "commissionAmount",
              oi.vendor_payable_amount AS "vendorPayable",
              oi.payout_status AS "payoutStatus", oi.created_at AS "createdAt"
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
        WHERE oi.vendor_id = $1
        ORDER BY oi.created_at DESC, oi.id DESC
        LIMIT $2 OFFSET $3`,
      [vendorId, limit, (page - 1) * limit],
    );
    const [count] = await this.dataSource.query(
      'SELECT COUNT(*)::int AS total FROM order_items WHERE vendor_id = $1',
      [vendorId],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        orderNumber: row.orderNumber,
        productName: row.productName,
        quantity: row.quantity,
        listedAmount: Number(row.listedAmount ?? 0),
        cardDiscountAmount: Number(row.cardDiscountAmount),
        commissionAmount: Number(row.commissionAmount),
        vendorPayable: row.vendorPayable === null ? null : Number(row.vendorPayable),
        payoutStatus: row.payoutStatus,
        createdAt: row.createdAt,
      })),
      total: count.total,
      page,
      limit,
    };
  }

  /**
   * Requests every payable amount that is not yet in a request: delivered lines still unpaid, plus
   * pending reversal adjustments. The lines and adjustments are attached to the new request.
   */
  async requestPayout(userId: string): Promise<PayoutRequestView> {
    return this.dataSource.transaction(async (em) => {
      const vendorId = await this.vendorIdFor(userId, em);
      // Serialises concurrent requests from the same vendor.
      const [vendorRow]: { bank_change_pending: { status: string } | null }[] = await em.query(
        'SELECT bank_change_pending FROM vendors WHERE id = $1 FOR UPDATE',
        [vendorId],
      );
      // M3: money does not go to new bank details until an admin has approved them.
      if (isBankChangePending(vendorRow?.bank_change_pending as VendorBankChange | null)) {
        throw new ConflictException(
          'Your bank details are waiting for admin approval. Payout requests pause until it is decided.',
        );
      }

      // Locks the lines it selects, so a return committing at the same time waits or is seen first.
      const items: { id: string; amount: string }[] = await em.query(
        `SELECT oi.id, oi.vendor_payable_amount AS amount
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
          WHERE oi.vendor_id = $1 AND oi.payout_status = 'unpaid' AND o.status = 'delivered'
          FOR UPDATE OF oi`,
        [vendorId],
      );
      const adjustments: { id: string; amount: string }[] = await em.query(
        `SELECT id, amount FROM vendor_payable_adjustments
          WHERE vendor_id = $1 AND status = 'pending'`,
        [vendorId],
      );

      const amount = roundMoney(
        items.reduce((sum, item) => sum + Number(item.amount), 0) +
          adjustments.reduce((sum, item) => sum + Number(item.amount), 0),
      );
      if (amount <= 0) {
        throw new BadRequestException('There is no payable balance to request yet');
      }

      const requests = em.getRepository(CommissionPayoutRequest);
      const request = await requests.save(
        requests.create({
          beneficiaryType: 'vendor',
          beneficiaryId: vendorId,
          amount,
          status: 'requested',
          requestedBy: userId,
        }),
      );
      if (items.length > 0) {
        // Only lines still unpaid are claimed; a line that changed state since it was selected fails the request.
        // TypeORM returns [rows, rowCount] for UPDATE, so the rows are the first element.
        const [claimed]: [unknown[], number] = await em.query(
          `UPDATE order_items SET payout_status = 'requested', payout_request_id = $1
            WHERE id = ANY($2) AND payout_status = 'unpaid'
            RETURNING id`,
          [request.id, items.map((item) => item.id)],
        );
        if (claimed.length !== items.length) {
          throw new ConflictException('A sale changed while this payout was being requested. Please try again.');
        }
      }
      if (adjustments.length > 0) {
        await em.query(
          `UPDATE vendor_payable_adjustments SET status = 'applied', payout_request_id = $1
            WHERE id = ANY($2)`,
          [request.id, adjustments.map((item) => item.id)],
        );
      }
      const [vendor] = (await em.query('SELECT business_name FROM vendors WHERE id = $1', [vendorId])) as {
        business_name: string;
      }[];
      return toPayoutRequestView(request, vendor?.business_name ?? null);
    });
  }

  /**
   * Reverses a vendor's payable for every line of an order that was cancelled or returned.
   * An unpaid line is marked reversed. A line already in a request or paid keeps its state, and a
   * negative adjustment nets against the vendor's next payout (design section 7 and Phase 5).
   * Called inside the order's transaction.
   */
  async reverseItemsForOrder(em: EntityManager, orderId: string): Promise<void> {
    await this.reverseVendorLines(em, orderId, null);
  }

  /**
   * Reverses the vendor payable for only the given order lines (a per-item return or an exchange).
   * Other lines of the same order keep their payable. Called inside the caller's transaction.
   */
  async reverseOrderItems(em: EntityManager, orderId: string, orderItemIds: string[]): Promise<void> {
    if (orderItemIds.length === 0) return;
    await this.reverseVendorLines(em, orderId, orderItemIds);
  }

  /**
   * Reverses the vendor payable for `units` of one order line (partial return).
   * - Unpaid or requested: the line's payable is reduced in place, so the next payout (or mark-paid)
   *   pays only what remains. The final unit reverses the line and takes the rounding remainder.
   * - Paid: the original payable is never changed. A pending negative adjustment nets against the
   *   vendor's next payout, released by units so the adjustments add up to the original payable.
   */
  async reverseOrderItemUnits(
    em: EntityManager,
    params: { orderItemId: string; units: number; lineUnits: number; returnedUnitsBefore: number },
  ): Promise<void> {
    const { orderItemId, units, lineUnits, returnedUnitsBefore } = params;
    const [item]: { id: string; vendor_id: string; payout_status: string; vendor_payable_amount: string | null }[] =
      await em.query(
        `SELECT id, vendor_id, payout_status, vendor_payable_amount
           FROM order_items WHERE id = $1 AND vendor_id IS NOT NULL FOR UPDATE`,
        [orderItemId],
      );
    if (!item || item.payout_status === 'reversed') return;
    const payable = Number(item.vendor_payable_amount ?? 0);
    const remainingUnits = lineUnits - returnedUnitsBefore;

    if (item.payout_status === 'unpaid' || item.payout_status === 'requested') {
      const release = amountForReturn({
        total: payable,
        alreadyReleased: 0,
        units,
        lineUnits: remainingUnits,
        returnedUnitsBefore: 0,
      });
      const left = roundMoney(payable - release);
      const fullyReturned = units === remainingUnits;
      await em.query(
        `UPDATE order_items
            SET vendor_payable_amount = $2,
                payout_status = CASE WHEN $3::boolean THEN 'reversed' ELSE payout_status END
          WHERE id = $1`,
        [orderItemId, left, fullyReturned],
      );
      return;
    }

    const [{ released }]: { released: string }[] = await em.query(
      `SELECT COALESCE(SUM(amount), 0) AS released FROM vendor_payable_adjustments WHERE order_item_id = $1`,
      [orderItemId],
    );
    const release = amountForReturn({
      total: payable,
      alreadyReleased: roundMoney(-Number(released)),
      units,
      lineUnits,
      returnedUnitsBefore,
    });
    if (release <= 0) return;
    await em
      .createQueryBuilder()
      .insert()
      .into(VendorPayableAdjustment)
      .values({
        vendorId: item.vendor_id,
        orderItemId: item.id,
        amount: roundMoney(-release),
        status: 'pending',
        payoutRequestId: null,
      })
      .execute();
  }

  private async reverseVendorLines(
    em: EntityManager,
    orderId: string,
    orderItemIds: string[] | null,
  ): Promise<void> {
    const items: { id: string; vendor_id: string; payout_status: string; vendor_payable_amount: string | null }[] =
      await em.query(
        `SELECT id, vendor_id, payout_status, vendor_payable_amount
           FROM order_items
          WHERE order_id = $1 AND vendor_id IS NOT NULL
            AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
          FOR UPDATE`,
        [orderId, orderItemIds],
      );
    for (const item of items) {
      if (item.payout_status === 'reversed') continue;
      // Unpaid and requested lines were never paid out, so they become reversed. A reversed line that
      // belongs to a request is left out when the request is paid (mark-paid pays only 'requested' lines).
      if (item.payout_status === 'unpaid' || item.payout_status === 'requested') {
        await em.query(`UPDATE order_items SET payout_status = 'reversed' WHERE id = $1`, [item.id]);
        continue;
      }
      const payable = Number(item.vendor_payable_amount ?? 0);
      if (payable <= 0) continue;
      await em
        .createQueryBuilder()
        .insert()
        .into(VendorPayableAdjustment)
        .values({
          vendorId: item.vendor_id,
          orderItemId: item.id,
          amount: roundMoney(-payable),
          status: 'pending',
          payoutRequestId: null,
        })
        .orIgnore()
        .execute();
    }
  }
}
