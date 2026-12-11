import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { CommissionChannel } from '@/modules/commission/enums/commission-channel.enum';
import { CommissionService } from '@/modules/commission/commission.service';
import { CommissionLedgerService } from '@/modules/commission-engine/services/commission-ledger.service';
import { CommissionOutboxService } from '@/modules/commission-engine/services/commission-outbox.service';
import type { VendorLineChannel } from '@/modules/commission-engine/enums/line-channel';
import { VendorCommissionService } from '@/modules/commission-engine/services/vendor-commission.service';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { Order } from '@/modules/orders/entities/order.entity';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { OrderStatusHistory } from '@/modules/orders/entities/order-status-history.entity';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';
import { OrdersService } from '@/modules/orders/orders.service';
import { RefundsService } from '@/modules/refunds/refunds.service';
import {
  ApproveReturnRequestDto,
  RejectReturnRequestDto,
} from '@/modules/returns/dto/decide-return-request.dto';
import { CreateReturnRequestDto } from '@/modules/returns/dto/create-return-request.dto';
import { RefundSource } from '@/modules/returns/entities/refund.entity';
import { ReturnRequestItem } from '@/modules/returns/entities/return-request-item.entity';
import { ReturnRequest } from '@/modules/returns/entities/return-request.entity';
import { ReturnRequestStatus } from '@/modules/returns/enums/return-request-status.enum';
import { ReturnRequestType } from '@/modules/returns/enums/return-request-type.enum';
import { WholesaleOrderItem } from '@/modules/wholesale/entities/wholesale-order-item.entity';
import { WholesaleOrderStatusHistory } from '@/modules/wholesale/entities/wholesale-order-status-history.entity';
import { WholesaleOrder } from '@/modules/wholesale/entities/wholesale-order.entity';
import { WholesaleOrdersService } from '@/modules/wholesale/wholesale-orders.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import {
  amountForReturn,
  isFullyReturned,
  returnableUnits,
} from '@/modules/returns/utils/partial-return.util';

interface ResolvedOrder {
  channel: CommissionChannel;
  id: string;
  orderNumber: string;
  status: OrderStatus;
}

const LINE_TABLE: Record<CommissionChannel, string> = {
  [CommissionChannel.RETAIL]: 'order_items',
  [CommissionChannel.WHOLESALE]: 'wholesale_order_items',
};

/** The commission-engine line channel for a return's order channel. */
const lineChannel = (channel: CommissionChannel): VendorLineChannel =>
  channel === CommissionChannel.RETAIL ? 'retail' : 'wholesale';

/**
 * Per-item returns and exchanges (docs/money-safety-plan.md section 2 and M1).
 * - A return covers some or all units of order lines. Each approved unit count restocks, reverses its
 *   share of the line's commission and vendor payable, and refunds its share of what was paid for that
 *   line (paid × N / M, the final unit takes the rounding remainder). Other lines are untouched.
 * - An exchange swaps one whole line for another variant. It reverses only that line's commission.
 * - The order moves to 'returned' only once every unit of every line has been returned.
 */
@Injectable()
export class ReturnsService {
  constructor(
    @InjectRepository(ReturnRequest)
    private readonly returnsRepository: Repository<ReturnRequest>,
    @InjectRepository(ReturnRequestItem)
    private readonly returnItemsRepository: Repository<ReturnRequestItem>,
    @InjectRepository(OrderItem)
    private readonly orderItemsRepository: Repository<OrderItem>,
    @InjectRepository(WholesaleOrderItem)
    private readonly wholesaleOrderItemsRepository: Repository<WholesaleOrderItem>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    private readonly ordersService: OrdersService,
    private readonly wholesaleOrdersService: WholesaleOrdersService,
    private readonly inventoryService: InventoryService,
    private readonly commissionService: CommissionService,
    private readonly commissionLedger: CommissionLedgerService,
    private readonly vendorCommission: VendorCommissionService,
    private readonly commissionOutbox: CommissionOutboxService,
    private readonly refundsService: RefundsService,
    private readonly dataSource: DataSource,
    private readonly auditLogService: AuditLogService,
  ) {}

  async create(
    buyerUserId: string,
    orderId: string,
    dto: CreateReturnRequestDto,
  ): Promise<ReturnRequest> {
    const order = await this.resolveOrderForUser(buyerUserId, orderId);
    if (order.status !== OrderStatus.DELIVERED) {
      throw new BadRequestException('Only a delivered order can be returned or exchanged');
    }

    const orderItemIds = dto.items.map((item) => item.orderItemId);
    if (new Set(orderItemIds).size !== orderItemIds.length) {
      throw new BadRequestException('Each order line can appear only once in a request');
    }
    if (dto.type === ReturnRequestType.EXCHANGE) {
      if (order.channel !== CommissionChannel.RETAIL) {
        throw new BadRequestException('Exchanges are available for retail orders only');
      }
      if (dto.items.length !== 1 || !dto.replacementVariantId) {
        throw new BadRequestException(
          'An exchange swaps exactly one order line for one replacement variant',
        );
      }
      const replacement = await this.variantsRepository.findOne({
        where: { id: dto.replacementVariantId },
      });
      if (!replacement || !replacement.isActive) {
        throw new BadRequestException('Replacement variant not found');
      }
    }

    const lines = await this.lineRepository(order.channel).find({
      where: { id: In(orderItemIds), orderId: order.id },
    });
    if (lines.length !== orderItemIds.length) {
      throw new BadRequestException('One or more lines do not belong to this order');
    }
    const used: { order_item_id: string; units: number }[] = await this.dataSource.query(
      `SELECT ri.order_item_id, COALESCE(SUM(ri.quantity), 0)::int AS units
         FROM return_request_items ri
         JOIN return_requests r ON r.id = ri.return_request_id
        WHERE ri.order_item_id = ANY($1::uuid[]) AND r.status::text = ANY($2::text[])
        GROUP BY ri.order_item_id`,
      [orderItemIds, [ReturnRequestStatus.REQUESTED, ReturnRequestStatus.APPROVED]],
    );
    for (const item of dto.items) {
      const line = lines.find((candidate) => candidate.id === item.orderItemId) as { quantity: number };
      const unitsInUse = used.find((row) => row.order_item_id === item.orderItemId)?.units ?? 0;
      const returnable = returnableUnits(line.quantity, unitsInUse);
      if (dto.type === ReturnRequestType.EXCHANGE) {
        if (item.quantity !== line.quantity) {
          throw new BadRequestException('An exchange swaps the whole order line');
        }
        if (returnable < line.quantity) {
          throw new BadRequestException(
            'One or more of these lines already has a return or exchange in progress or completed',
          );
        }
      }
      if (item.quantity > returnable) {
        throw new BadRequestException(
          returnable === 0
            ? 'This line has already been fully returned or has a return in progress'
            : `Only ${returnable} unit(s) of this line can still be returned`,
        );
      }
    }

    const reason =
      dto.note?.trim() || dto.items.map((item) => item.reason).join('; ');
    try {
      return await this.dataSource.transaction(async (em) => {
        const request = await em.getRepository(ReturnRequest).save(
          em.getRepository(ReturnRequest).create({
            orderChannel: order.channel,
            orderId: order.id,
            orderNumber: order.orderNumber,
            buyerUserId,
            type: dto.type,
            reason,
            orderItemId: dto.type === ReturnRequestType.EXCHANGE ? orderItemIds[0] : null,
            replacementVariantId:
              dto.type === ReturnRequestType.EXCHANGE ? (dto.replacementVariantId ?? null) : null,
          }),
        );
        const itemRepository = em.getRepository(ReturnRequestItem);
        for (const item of dto.items) {
          await itemRepository.save(
            itemRepository.create({
              returnRequestId: request.id,
              orderItemId: item.orderItemId,
              quantity: item.quantity,
              reason: item.reason,
            }),
          );
        }
        return request;
      });
    } catch (error) {
      // A partial unique index allows one open request per order; a second one fails here.
      if ((error as { driverError?: { code?: string } }).driverError?.code === '23505') {
        throw new BadRequestException('This order already has an open return or exchange request');
      }
      throw error;
    }
  }

  async listMine(buyerUserId: string): Promise<ReturnRequest[]> {
    const requests = await this.returnsRepository.find({
      where: { buyerUserId },
      order: { createdAt: 'DESC' },
    });
    return this.withItems(requests);
  }

  /** The customer's own return requests for one order. */
  async listForOrder(buyerUserId: string, orderId: string): Promise<ReturnRequest[]> {
    await this.resolveOrderForUser(buyerUserId, orderId);
    const requests = await this.returnsRepository.find({
      where: { orderId, buyerUserId },
      order: { createdAt: 'DESC' },
    });
    return this.withItems(requests);
  }

  async listAll(status?: ReturnRequestStatus): Promise<ReturnRequest[]> {
    const requests = await this.returnsRepository.find({
      where: status ? { status } : {},
      order: { createdAt: 'DESC' },
      take: 200,
    });
    return this.withItems(requests);
  }

  async findOrFail(id: string): Promise<ReturnRequest> {
    const request = await this.returnsRepository.findOne({ where: { id } });
    if (!request) {
      throw new NotFoundException('Return/exchange request not found');
    }
    const [withItems] = await this.withItems([request]);
    return withItems;
  }

  async getForUser(buyerUserId: string, id: string): Promise<ReturnRequest> {
    const request = await this.findOrFail(id);
    if (request.buyerUserId !== buyerUserId) {
      throw new ForbiddenException('This request does not belong to you');
    }
    return request;
  }

  async getForRequester(id: string, requester: { id: string; role: UserRole }): Promise<ReturnRequest> {
    if (requester.role === UserRole.SUPER_ADMIN) {
      return this.findOrFail(id);
    }
    return this.getForUser(requester.id, id);
  }

  /**
   * Approves every line of a request with the admin's restock decision for each. Locks the request
   * so one approval runs at a time; everything (stock, commission, vendor payable, refunds) commits
   * together or not at all.
   */
  async approve(id: string, actorUserId: string, dto: ApproveReturnRequestDto): Promise<ReturnRequest> {
    await this.dataSource.transaction(async (em) => {
      const request = await em.getRepository(ReturnRequest).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!request) {
        throw new NotFoundException('Return/exchange request not found');
      }
      if (request.status !== ReturnRequestStatus.REQUESTED) {
        throw new BadRequestException('This request has already been decided');
      }

      const items = await em.getRepository(ReturnRequestItem).find({ where: { returnRequestId: id } });
      const restockByItem = new Map(dto.items.map((item) => [item.returnItemId, item.restock]));
      if (dto.items.length !== items.length || items.some((item) => !restockByItem.has(item.id))) {
        throw new BadRequestException('Say whether each returned item goes back into stock');
      }

      const order = await this.lockOrder(em, request.orderChannel, request.orderId);
      if (order.status !== OrderStatus.DELIVERED) {
        throw new BadRequestException('Only a delivered order can be returned or exchanged');
      }
      const lines = await em.getRepository(this.lineEntity(request.orderChannel)).find({
        where: { id: In(items.map((item) => item.orderItemId)) },
      });

      if (request.type === ReturnRequestType.EXCHANGE) {
        await this.applyExchange(em, request, items, lines, restockByItem, actorUserId);
      } else {
        await this.applyReturn(em, request, order, items, lines, restockByItem, actorUserId);
      }

      await em.getRepository(ReturnRequest).update(id, {
        status: ReturnRequestStatus.APPROVED,
        decidedByUserId: actorUserId,
        decidedAt: new Date(),
      });
      await this.auditLogService.record(
        {
          actorUserId,
          action: 'return_request.approved',
          entityName: 'ReturnRequest',
          entityId: id,
          newValue: { items: dto.items },
        },
        em,
      );
    });

    // Reversal events are sent only after the commit. Best effort: a failure stays pending.
    await this.commissionOutbox.dispatchAfterCommit();
    return this.findOrFail(id);
  }

  async reject(id: string, actorUserId: string, dto: RejectReturnRequestDto): Promise<ReturnRequest> {
    await this.dataSource.transaction(async (em) => {
      const result = await em.getRepository(ReturnRequest).update(
        { id, status: ReturnRequestStatus.REQUESTED },
        {
          status: ReturnRequestStatus.REJECTED,
          decisionNote: dto.reason,
          decidedByUserId: actorUserId,
          decidedAt: new Date(),
        },
      );
      if (!result.affected) {
        throw new BadRequestException('This request has already been decided');
      }
      await this.auditLogService.record(
        {
          actorUserId,
          action: 'return_request.rejected',
          entityName: 'ReturnRequest',
          entityId: id,
          newValue: { reason: dto.reason },
        },
        em,
      );
    });
    return this.findOrFail(id);
  }

  private async applyReturn(
    em: EntityManager,
    request: ReturnRequest,
    order: { paymentStatus: PaymentStatus },
    items: ReturnRequestItem[],
    lines: (OrderItem | WholesaleOrderItem)[],
    restockByItem: Map<string, boolean>,
    actorUserId: string,
  ): Promise<void> {
    const refundLines: { orderItemId: string; amount: number }[] = [];
    for (const item of items) {
      const line = lines.find((candidate) => candidate.id === item.orderItemId);
      if (!line) {
        throw new NotFoundException('An order line in this request no longer exists');
      }
      const restock = restockByItem.get(item.id) as boolean;
      const units = item.quantity;
      const lineUnits = line.quantity;
      const { units: unitsBefore, refunded } = await this.approvedReturnTotals(em, line.id, request.id);
      if (unitsBefore + units > lineUnits) {
        throw new BadRequestException(
          `Only ${lineUnits - unitsBefore} unit(s) of this line can still be returned`,
        );
      }
      const refund = amountForReturn({
        total: line.paidAmount ?? 0,
        alreadyReleased: refunded,
        units,
        lineUnits,
        returnedUnitsBefore: unitsBefore,
      });

      await this.inventoryService.recordReturn(
        line.productVariantId,
        line.branchId,
        units,
        restock,
        actorUserId,
        `Returned on request ${request.id}`,
        em,
      );
      // Retail and wholesale lines reverse the same way (M5); only the line table and source differ.
      const channel = lineChannel(request.orderChannel);
      await this.commissionLedger.reverseOrderItemUnits(em, {
        itemId: line.id,
        returnItemId: item.id,
        units,
        lineUnits,
        returnedUnitsBefore: unitsBefore,
        channel,
      });
      await this.vendorCommission.reverseOrderItemUnits(em, {
        orderItemId: line.id,
        units,
        lineUnits,
        returnedUnitsBefore: unitsBefore,
        channel,
      });
      await em.getRepository(ReturnRequestItem).update(item.id, {
        restock,
        refundAmount: refund,
      });
      refundLines.push({ orderItemId: line.id, amount: refund });
    }

    // Only a paid order has money to give back. A COD order that was never delivered as paid has none.
    if (order.paymentStatus === PaymentStatus.PAID) {
      await this.refundsService.createForLines(em, {
        orderChannel: request.orderChannel,
        orderId: request.orderId,
        source: RefundSource.RETURN,
        returnRequestId: request.id,
        reason: `Return approved: ${request.reason}`,
        requestedBy: actorUserId,
        lines: refundLines,
      });
    }

    if (await this.everyUnitReturned(em, request.orderChannel, request.orderId, request.id)) {
      await this.closeReturnedOrder(em, request, actorUserId);
    }
  }

  private async applyExchange(
    em: EntityManager,
    request: ReturnRequest,
    items: ReturnRequestItem[],
    lines: (OrderItem | WholesaleOrderItem)[],
    restockByItem: Map<string, boolean>,
    actorUserId: string,
  ): Promise<void> {
    const item = items[0];
    const line = lines.find((candidate) => candidate.id === item.orderItemId);
    if (!line || !request.replacementVariantId) {
      throw new NotFoundException('The original order line no longer exists');
    }
    const restock = restockByItem.get(item.id) as boolean;

    await this.inventoryService.recordReturn(
      line.productVariantId,
      line.branchId,
      line.quantity,
      restock,
      actorUserId,
      `Exchanged out on request ${request.id}`,
      em,
    );
    // The replacement is filled from whichever branch holds it, like a new order line.
    const reservation = await this.inventoryService.reserveForLine(
      request.replacementVariantId,
      line.quantity,
      em,
    );
    await this.inventoryService.consumeReservation(reservation.id, em);

    // Only the exchanged line's commission and vendor payable are reversed; the rest of the order stands.
    await this.commissionLedger.reverseOrderItem(em, line.id, lineChannel(request.orderChannel));
    await this.vendorCommission.reverseOrderItems(em, request.orderId, [line.id]);
    await em.getRepository(ReturnRequestItem).update(item.id, { restock, refundAmount: null });
  }

  /** Marks the order returned after its last line was returned, and reverses what is still open. */
  private async closeReturnedOrder(
    em: EntityManager,
    request: ReturnRequest,
    actorUserId: string,
  ): Promise<void> {
    const note = `Approved return request ${request.id}`;
    if (request.orderChannel === CommissionChannel.RETAIL) {
      await em.getRepository(Order).update(request.orderId, { status: OrderStatus.RETURNED });
      await em.getRepository(OrderStatusHistory).save(
        em.getRepository(OrderStatusHistory).create({
          orderId: request.orderId,
          status: OrderStatus.RETURNED,
          note,
          actorUserId,
        }),
      );
    } else {
      await em.getRepository(WholesaleOrder).update(request.orderId, { status: OrderStatus.RETURNED });
      await em.getRepository(WholesaleOrderStatusHistory).save(
        em.getRepository(WholesaleOrderStatusHistory).create({
          orderId: request.orderId,
          status: OrderStatus.RETURNED,
          note,
          actorUserId,
        }),
      );
    }
    // Order-level commission entries: reversed once, when the whole order is closed. Each line's
    // commission and vendor payable were already reversed unit by unit in applyReturn.
    await this.commissionService.reverseForOrder(request.orderId, em);
    await this.commissionLedger.reverseForOrder(em, request.orderId);
  }

  /** Units of one line already approved for return (excluding the current request) and the refund released for them. */
  private async approvedReturnTotals(
    em: EntityManager,
    orderItemId: string,
    currentRequestId: string,
  ): Promise<{ units: number; refunded: number }> {
    const [row]: { units: number; refunded: string }[] = await em.query(
      `SELECT COALESCE(SUM(ri.quantity), 0)::int AS units, COALESCE(SUM(ri.refund_amount), 0) AS refunded
         FROM return_request_items ri
         JOIN return_requests r ON r.id = ri.return_request_id
        WHERE ri.order_item_id = $1 AND r.type = $2 AND r.status = $3 AND r.id <> $4`,
      [orderItemId, ReturnRequestType.RETURN, ReturnRequestStatus.APPROVED, currentRequestId],
    );
    return { units: row.units, refunded: Number(row.refunded) };
  }

  /**
   * True when every unit of every line is covered by an approved return. The current request is
   * still 'requested' while this runs, so it is counted explicitly.
   */
  private async everyUnitReturned(
    em: EntityManager,
    channel: CommissionChannel,
    orderId: string,
    currentRequestId: string,
  ): Promise<boolean> {
    const rows: { quantity: number; returned: number }[] = await em.query(
      `SELECT l.quantity, COALESCE(SUM(ri.quantity) FILTER (
                WHERE r.type = $2 AND (r.status = $3 OR r.id = $4)), 0)::int AS returned
         FROM ${LINE_TABLE[channel]} l
         LEFT JOIN return_request_items ri ON ri.order_item_id = l.id
         LEFT JOIN return_requests r ON r.id = ri.return_request_id
        WHERE l.order_id = $1
        GROUP BY l.id, l.quantity`,
      [orderId, ReturnRequestType.RETURN, ReturnRequestStatus.APPROVED, currentRequestId],
    );
    return isFullyReturned(rows.map((row) => ({ quantity: row.quantity, returnedUnits: row.returned })));
  }

  private async lockOrder(
    em: EntityManager,
    channel: CommissionChannel,
    orderId: string,
  ): Promise<{ status: OrderStatus; paymentStatus: PaymentStatus }> {
    const order =
      channel === CommissionChannel.RETAIL
        ? await em.getRepository(Order).findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } })
        : await em.getRepository(WholesaleOrder).findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  private lineEntity(channel: CommissionChannel): typeof OrderItem | typeof WholesaleOrderItem {
    return channel === CommissionChannel.RETAIL ? OrderItem : WholesaleOrderItem;
  }

  private lineRepository(channel: CommissionChannel): Repository<OrderItem | WholesaleOrderItem> {
    return (channel === CommissionChannel.RETAIL
      ? this.orderItemsRepository
      : this.wholesaleOrderItemsRepository) as Repository<OrderItem | WholesaleOrderItem>;
  }

  /** Resolves a buyer's order across both channels. Throws 404 when it isn't theirs or doesn't exist. */
  private async resolveOrderForUser(buyerUserId: string, orderId: string): Promise<ResolvedOrder> {
    try {
      const order = await this.ordersService.getForUser(buyerUserId, orderId);
      return { channel: CommissionChannel.RETAIL, id: order.id, orderNumber: order.orderNumber, status: order.status };
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
    const order = await this.wholesaleOrdersService.getForUser(buyerUserId, orderId);
    return { channel: CommissionChannel.WHOLESALE, id: order.id, orderNumber: order.orderNumber, status: order.status };
  }

  private async withItems(requests: ReturnRequest[]): Promise<ReturnRequest[]> {
    if (requests.length === 0) return requests;
    const items = await this.returnItemsRepository.find({
      where: { returnRequestId: In(requests.map((request) => request.id)) },
      order: { createdAt: 'ASC' },
    });
    return requests.map((request) =>
      Object.assign(request, {
        items: items.filter((item) => item.returnRequestId === request.id),
      }),
    );
  }
}
