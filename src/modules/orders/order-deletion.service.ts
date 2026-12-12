import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CommissionEntry } from '@/modules/commission/entities/commission-entry.entity';
import { CommissionLedgerLine } from '@/modules/commission-engine/entities/commission-ledger-line.entity';
import { CommissionOutboxEvent } from '@/modules/commission-engine/entities/commission-outbox-event.entity';
import { VendorPayableAdjustment } from '@/modules/commission-engine/entities/vendor-payable-adjustment.entity';
import { DiscountCampaignUsage } from '@/modules/card-discounts/entities/discount-campaign-usage.entity';
import { CouponRedemption } from '@/modules/coupons/entities/coupon-redemption.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { Order } from '@/modules/orders/entities/order.entity';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { OrdersService } from '@/modules/orders/orders.service';
import { ProductReview } from '@/modules/reviews/entities/product-review.entity';
import { Refund } from '@/modules/returns/entities/refund.entity';
import { ReturnRequest } from '@/modules/returns/entities/return-request.entity';
import { SaleAttribution } from '@/modules/sale-attribution/entities/sale-attribution.entity';

/** Ledger source names used when an order's lines are written (see commission-ledger.service). */
const ORDER_ITEM_SOURCE = 'order_item';
const ORDER_ATTRIBUTION_SOURCE = 'order';

/** Orders that have reached the customer. Their money has moved, so they stay on record. */
const DELIVERED_OR_LATER: readonly OrderStatus[] = [
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
  OrderStatus.RETURNED,
];

/**
 * Permanent deletion of a retail order, for clearing test data.
 *
 * An open order is cancelled first, which returns its stock and reverses its commission. The order
 * and every commission record that belongs to it are then removed in one transaction. The delete is
 * refused, and nothing changes, once money has moved: shipped or delivered orders, shipments,
 * refunds, returns, commission that was requested or paid out, or commission already sent to the
 * card system.
 */
@Injectable()
export class OrderDeletionService {
  private readonly logger = new Logger(OrderDeletionService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly ordersService: OrdersService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async deleteOrder(orderId: string, actor: AuthenticatedUser): Promise<void> {
    const order = await this.dataSource.getRepository(Order).findOne({
      where: { id: orderId },
      relations: { items: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (DELIVERED_OR_LATER.includes(order.status)) {
      throw new BadRequestException(
        'Shipped, delivered or returned orders cannot be deleted. Keep them on record.',
      );
    }

    const itemIds = (order.items ?? []).map((item) => item.id);
    await this.assertNoMoneyMoved(this.dataSource.manager, orderId, itemIds);

    if (order.status !== OrderStatus.CANCELLED) {
      // Returns the stock and reverses commission, the same as cancelling from the order page.
      await this.ordersService.updateStatusByAdmin(
        orderId,
        OrderStatus.CANCELLED,
        actor.id,
        'Deleted by admin (test data)',
      );
    }

    try {
      await this.dataSource.transaction(async (em) => {
        await this.removeOrderRecords(em, orderId, itemIds);
      });
    } catch (error) {
      // The cancel above has already run, so say what state the order is in.
      this.logger.error(`Order ${orderId} was cancelled but could not be deleted: ${String(error)}`);
      throw new BadRequestException(
        'The order was cancelled, but it could not be deleted. It is still on record as cancelled. Try the delete again.',
      );
    }

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'order.deleted',
      entityName: 'Order',
      entityId: orderId,
      previousValue: { orderNumber: order.orderNumber, status: order.status },
    });
  }

  /** Throws if any money has moved for this order. Reads only, so a refusal changes nothing. */
  private async assertNoMoneyMoved(
    em: EntityManager,
    orderId: string,
    itemIds: string[],
  ): Promise<void> {
    const shipments = await em.count(Shipment, { where: { orderId } });
    if (shipments > 0) {
      throw new BadRequestException('This order has a courier shipment and cannot be deleted.');
    }
    const refunds = await em.count(Refund, { where: { orderId } });
    if (refunds > 0) {
      throw new BadRequestException('This order has a refund and cannot be deleted.');
    }
    const returns = await em.count(ReturnRequest, { where: { orderId } });
    if (returns > 0) {
      throw new BadRequestException('This order has a return request and cannot be deleted.');
    }

    if (itemIds.length === 0) return;

    const lines = await em.find(CommissionLedgerLine, {
      where: { sourceType: ORDER_ITEM_SOURCE, sourceId: In(itemIds) },
      select: { id: true, status: true },
    });
    if (lines.some((line) => line.status === 'requested' || line.status === 'paid')) {
      throw new BadRequestException(
        "This order's commission has already been requested or paid out and cannot be deleted.",
      );
    }
    const lineIds = lines.map((line) => line.id);
    if (lineIds.length > 0) {
      const sent = await em.count(CommissionOutboxEvent, {
        where: { lineId: In(lineIds), status: 'sent' },
      });
      if (sent > 0) {
        throw new BadRequestException(
          "This order's commission has already been sent to the card system and cannot be deleted.",
        );
      }
    }

    // Any adjustment is money the vendor still owes or has already been charged for, pending or not.
    const adjustments = await em.count(VendorPayableAdjustment, {
      where: { orderItemId: In(itemIds) },
    });
    if (adjustments > 0) {
      throw new BadRequestException(
        "This order has a vendor payable adjustment and cannot be deleted. Keep it on record.",
      );
    }
  }

  /** Removes the order and every record that points at it, children before parents. */
  private async removeOrderRecords(
    em: EntityManager,
    orderId: string,
    itemIds: string[],
  ): Promise<void> {
    // Ledger lines: the original lines, then the reversals that point at them, then their outbox rows.
    const originals = itemIds.length
      ? await em.find(CommissionLedgerLine, {
          where: { sourceType: ORDER_ITEM_SOURCE, sourceId: In(itemIds) },
          select: { id: true },
        })
      : [];
    const originalIds = originals.map((line) => line.id);
    const reversals = originalIds.length
      ? await em.find(CommissionLedgerLine, {
          where: { reversalOfId: In(originalIds) },
          select: { id: true },
        })
      : [];
    const reversalIds = reversals.map((line) => line.id);
    const allLineIds = [...originalIds, ...reversalIds];

    if (allLineIds.length > 0) {
      await em.delete(CommissionOutboxEvent, { lineId: In(allLineIds) });
    }
    if (reversalIds.length > 0) {
      await em.delete(CommissionLedgerLine, { id: In(reversalIds) });
    }
    if (originalIds.length > 0) {
      await em.delete(CommissionLedgerLine, { id: In(originalIds) });
    }

    await em.delete(SaleAttribution, { sourceType: ORDER_ATTRIBUTION_SOURCE, sourceId: orderId });
    await em.delete(CommissionEntry, { orderId });
    await em.delete(CouponRedemption, { orderId });
    await em.delete(DiscountCampaignUsage, { orderId });
    await em.delete(ProductReview, { orderId });

    // Order items, status history and fulfilment history are removed by the database cascade.
    await em.delete(Order, { id: orderId });
  }
}
