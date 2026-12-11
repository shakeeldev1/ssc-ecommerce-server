import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { Configuration } from '@/config/configuration';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { findUnpurchasableVariantIds } from '@/modules/catalog/utils/purchasability.util';
import { CommissionService } from '@/modules/commission/commission.service';
import { CommissionAgreementsService } from '@/modules/commission-engine/services/commission-agreements.service';
import { VendorCommissionService } from '@/modules/commission-engine/services/vendor-commission.service';
import { vendorPayableFor } from '@/modules/orders/utils/vendor-line-pricing';
import { CommissionLedgerService } from '@/modules/commission-engine/services/commission-ledger.service';
import { CommissionOutboxService } from '@/modules/commission-engine/services/commission-outbox.service';
import { CommissionChannel } from '@/modules/commission/enums/commission-channel.enum';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { ShippingAddressDto } from '@/modules/orders/dto/shipping-address.dto';
import { CheckoutWholesaleDto } from '@/modules/wholesale/dto/checkout-wholesale.dto';
import { ListWholesaleOrdersQueryDto } from '@/modules/wholesale/dto/list-wholesale-orders-query.dto';
import {
  ALLOWED_STATUS_TRANSITIONS,
  CANCELLABLE_STATUSES,
  OrderStatus,
} from '@/modules/orders/enums/order-status.enum';
import { PaymentMethod } from '@/modules/orders/enums/payment-method.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';
import { generateOrderNumber } from '@/modules/orders/utils/generate-order-number.util';
import { TaxService } from '@/modules/tax/tax.service';
import { WholesaleOrderItem } from '@/modules/wholesale/entities/wholesale-order-item.entity';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { allocatePaidShares } from '@/modules/refunds/refund-allocation';
import { RefundSource } from '@/modules/returns/entities/refund.entity';
import { WholesaleOrderStatusHistory } from '@/modules/wholesale/entities/wholesale-order-status-history.entity';
import { WholesaleOrder } from '@/modules/wholesale/entities/wholesale-order.entity';
import { WholesaleCartService } from '@/modules/wholesale/wholesale-cart.service';

const ORDER_RELATIONS = { items: true, statusHistory: true };

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

@Injectable()
export class WholesaleOrdersService {
  constructor(
    @InjectRepository(WholesaleOrder)
    private readonly ordersRepository: Repository<WholesaleOrder>,
    @InjectRepository(WholesaleOrderItem)
    private readonly orderItemsRepository: Repository<WholesaleOrderItem>,
    @InjectRepository(WholesaleOrderStatusHistory)
    private readonly statusHistoryRepository: Repository<WholesaleOrderStatusHistory>,
    private readonly cartService: WholesaleCartService,
    private readonly inventoryService: InventoryService,
    private readonly commissionService: CommissionService,
    private readonly commissionLedger: CommissionLedgerService,
    private readonly refundsService: RefundsService,
    private readonly commissionOutbox: CommissionOutboxService,
    private readonly taxService: TaxService,
    private readonly configService: ConfigService<Configuration, true>,
    private readonly dataSource: DataSource,
    private readonly commissionAgreements: CommissionAgreementsService,
    private readonly vendorCommission: VendorCommissionService,
  ) {}

  private isPaymentStubAllowed(): boolean {
    return this.configService.get('payments', { infer: true }).allowStub;
  }

  /**
   * Throws if any requested variant can no longer be bought wholesale: the product or vendor
   * state changed, or the vendor withdrew wholesale eligibility after the line was added.
   * Returns the loaded variants so callers can apply further rules (MOQ) without re-querying.
   */
  private async assertVariantsPurchasable(
    em: EntityManager,
    variantIds: string[],
  ): Promise<ProductVariant[]> {
    const variants = await em.getRepository(ProductVariant).find({
      where: { id: In(variantIds) },
      relations: { product: { vendor: true } },
    });
    const unavailable = new Set(findUnpurchasableVariantIds(variants, variantIds));
    for (const variant of variants) {
      if (!variant.isWholesaleEligible) unavailable.add(variant.id);
    }
    if (unavailable.size > 0) {
      throw new ConflictException({
        message: 'Some items are no longer available. Please review your wholesale cart.',
        unavailableVariantIds: [...unavailable],
      });
    }
    return variants;
  }

  /** MOQ is re-checked at checkout: a vendor may raise a variant's minimum after the line was added. */
  private assertCartMeetsMoq(
    variants: ProductVariant[],
    lines: { item: { productVariantId: string; quantity: number } }[],
  ): void {
    for (const line of lines) {
      const variant = variants.find((v) => v.id === line.item.productVariantId);
      if (variant && variant.wholesaleMoq !== null && line.item.quantity < variant.wholesaleMoq) {
        throw new BadRequestException(
          `This variant requires a minimum order quantity of ${variant.wholesaleMoq}. Update your wholesale cart and try again.`,
        );
      }
    }
  }

  async checkout(buyerUserId: string, dto: CheckoutWholesaleDto): Promise<WholesaleOrder> {
    if (dto.paymentMethod === PaymentMethod.ONLINE_STUB && !this.isPaymentStubAllowed()) {
      throw new BadRequestException(
        'Online payment is not available yet. Please choose cash on delivery.',
      );
    }

    // One transaction under the cart lock: a double-submitted checkout waits here, then finds the
    // cart empty, and any failure part-way (e.g. a line out of stock) rolls back all stock moves.
    const orderId = await this.dataSource.transaction(async (em) => {
      await this.cartService.lockCart(buyerUserId, em);
      const cart = await this.cartService.getSummary(buyerUserId, em);
      if (cart.lines.length === 0) {
        throw new BadRequestException('Your wholesale cart is empty');
      }

      const variants = await this.assertVariantsPurchasable(
        em,
        cart.lines.map((line) => line.item.productVariantId),
      );
      this.assertCartMeetsMoq(variants, cart.lines);

      const subtotal = roundMoney(cart.subtotal);
      const taxBreakdown = this.taxService.computeTax(subtotal);
      const taxAmount = taxBreakdown.totalTax;
      const totalAmount = roundMoney(subtotal + taxAmount);

      const lineBranchIds = new Map<string, string | null>();
      for (const line of cart.lines) {
        const reservation = await this.inventoryService.reserveForLine(
          line.item.productVariantId,
          line.item.quantity,
          em,
        );
        await this.inventoryService.consumeReservation(reservation.id, em);
        lineBranchIds.set(line.item.id, reservation.branchId);
      }

      const isOnlinePaid = dto.paymentMethod === PaymentMethod.ONLINE_STUB;
      const orderNumber = generateOrderNumber();
      const orders = em.getRepository(WholesaleOrder);
      const order = await orders.save(
        orders.create({
          orderNumber,
          invoiceNumber: `INV-${orderNumber}`,
          buyerUserId,
          status: isOnlinePaid ? OrderStatus.CONFIRMED : OrderStatus.PENDING,
          paymentMethod: dto.paymentMethod,
          paymentStatus: isOnlinePaid ? PaymentStatus.PAID : PaymentStatus.UNPAID,
          shippingAddress: {
            fullName: dto.shippingAddress.fullName,
            phone: dto.shippingAddress.phone,
            line1: dto.shippingAddress.line1,
            line2: dto.shippingAddress.line2 ?? null,
            city: dto.shippingAddress.city,
            state: dto.shippingAddress.state,
            postalCode: dto.shippingAddress.postalCode ?? null,
            country: dto.shippingAddress.country ?? 'Pakistan',
          },
          subtotal,
          taxAmount,
          taxBreakdown,
          totalAmount,
        }),
      );

      const orderItems = em.getRepository(WholesaleOrderItem);
      await orderItems.save(
        cart.lines.map((line) =>
          orderItems.create({
            orderId: order.id,
            productVariantId: line.item.productVariantId,
            branchId: lineBranchIds.get(line.item.id) ?? null,
            productName: line.item.productVariant.product?.name ?? line.item.productVariant.sku,
            sku: line.item.productVariant.sku,
            variantAttributes: line.item.productVariant.attributes,
            unitPrice: line.unitPrice,
            quantity: line.item.quantity,
            lineTotal: line.lineTotal,
            vendorId: line.item.productVariant.product?.vendorId ?? null,
            listedAmount: line.lineTotal,
          }),
        ),
      );
      await this.assignPaidShares(em, order.id, order.totalAmount);
      await this.recordVendorLines(em, order.id);

      await em.getRepository(WholesaleOrderStatusHistory).save(
        em.getRepository(WholesaleOrderStatusHistory).create({
          orderId: order.id,
          status: order.status,
          note: 'Wholesale order placed',
          actorUserId: buyerUserId,
        }),
      );

      await this.cartService.clear(buyerUserId, em);

      await this.commissionService.computeForOrder(
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          buyerUserId,
          // Commission is computed on the pre-tax goods value, never on the tax.
          totalAmount: subtotal,
          channel: CommissionChannel.WHOLESALE,
        },
        em,
      );

      return order.id;
    });

    return this.findOrFail(orderId);
  }

  /**
   * Places a single-line order at an accepted quotation's fixed price/quantity, bypassing the cart and
   * any tier pricing. Runs inside the caller's transaction (`em`), so the quotation's acceptance and
   * this order commit or roll back together.
   */
  async createFromQuotation(
    em: EntityManager,
    buyerUserId: string,
    productVariantId: string,
    quantity: number,
    pricePerUnit: number,
    shippingAddress: ShippingAddressDto,
    paymentMethod: PaymentMethod,
  ): Promise<WholesaleOrder> {
    if (paymentMethod === PaymentMethod.ONLINE_STUB && !this.isPaymentStubAllowed()) {
      throw new BadRequestException(
        'Online payment is not available yet. Please choose cash on delivery.',
      );
    }

    const variant = await em.getRepository(ProductVariant).findOne({
      where: { id: productVariantId },
      relations: { product: { vendor: true } },
    });
    if (!variant) {
      throw new NotFoundException('Product variant not found');
    }
    await this.assertVariantsPurchasable(em, [productVariantId]);

    const reservation = await this.inventoryService.reserveForLine(productVariantId, quantity, em);
    await this.inventoryService.consumeReservation(reservation.id, em);

    const isOnlinePaid = paymentMethod === PaymentMethod.ONLINE_STUB;
    const orderNumber = generateOrderNumber();
    const lineTotal = roundMoney(pricePerUnit * quantity);
    const taxBreakdown = this.taxService.computeTax(lineTotal);
    const taxAmount = taxBreakdown.totalTax;
    const orders = em.getRepository(WholesaleOrder);
    const order = await orders.save(
      orders.create({
        orderNumber,
        invoiceNumber: `INV-${orderNumber}`,
        buyerUserId,
        status: isOnlinePaid ? OrderStatus.CONFIRMED : OrderStatus.PENDING,
        paymentMethod,
        paymentStatus: isOnlinePaid ? PaymentStatus.PAID : PaymentStatus.UNPAID,
        shippingAddress: {
          fullName: shippingAddress.fullName,
          phone: shippingAddress.phone,
          line1: shippingAddress.line1,
          line2: shippingAddress.line2 ?? null,
          city: shippingAddress.city,
          state: shippingAddress.state,
          postalCode: shippingAddress.postalCode ?? null,
          country: shippingAddress.country ?? 'Pakistan',
        },
        subtotal: lineTotal,
        taxAmount,
        taxBreakdown,
        totalAmount: roundMoney(lineTotal + taxAmount),
      }),
    );

    const orderItems = em.getRepository(WholesaleOrderItem);
    await orderItems.save(
      orderItems.create({
        orderId: order.id,
        productVariantId,
        branchId: reservation.branchId,
        productName: variant.product?.name ?? variant.sku,
        sku: variant.sku,
        variantAttributes: variant.attributes,
        unitPrice: pricePerUnit,
        quantity,
        lineTotal,
        vendorId: variant.product?.vendorId ?? null,
        listedAmount: lineTotal,
      }),
    );
    await this.assignPaidShares(em, order.id, order.totalAmount);
    await this.recordVendorLines(em, order.id);

    await em.getRepository(WholesaleOrderStatusHistory).save(
      em.getRepository(WholesaleOrderStatusHistory).create({
        orderId: order.id,
        status: order.status,
        note: 'Order placed from an accepted quotation',
        actorUserId: buyerUserId,
      }),
    );

    await this.commissionService.computeForOrder(
      {
        orderId: order.id,
        orderNumber: order.orderNumber,
        buyerUserId,
        // Commission is computed on the pre-tax goods value, never on the tax.
        totalAmount: lineTotal,
        channel: CommissionChannel.WHOLESALE,
      },
      em,
    );

    return order;
  }

  async listMine(
    buyerUserId: string,
    query: ListWholesaleOrdersQueryDto,
  ): Promise<PaginatedResult<WholesaleOrder>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.ordersRepository.findAndCount({
      where: query.status ? { buyerUserId, status: query.status } : { buyerUserId },
      relations: ORDER_RELATIONS,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  async listAll(query: ListWholesaleOrdersQueryDto): Promise<PaginatedResult<WholesaleOrder>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.ordersRepository.findAndCount({
      where: query.status ? { status: query.status } : {},
      relations: ORDER_RELATIONS,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  /** Sets each line's paid share of the order total (see allocatePaidShares). Runs inside the order's transaction. */
  /**
   * M5: a vendor's wholesale line writes its commission lines and vendor payable exactly like a retail
   * line (same agreement, same ledger, same payout). Platform-owned lines carry none. Runs inside the
   * order's transaction, after the items are saved.
   */
  private async recordVendorLines(em: EntityManager, orderId: string): Promise<void> {
    const repository = em.getRepository(WholesaleOrderItem);
    const items = await repository.find({ where: { orderId } });
    for (const item of items) {
      if (!item.vendorId || item.listedAmount === null) continue;
      const agreement = await this.commissionAgreements.findCurrent('vendor', item.vendorId, em);
      let commission = 0;
      if (agreement) {
        const allocation = await this.commissionLedger.recordWholesaleOrderItem(
          em,
          { id: item.id, orderId, vendorId: item.vendorId, listedAmount: item.listedAmount },
          agreement,
        );
        commission = roundMoney(allocation.lines.reduce((sum, line) => sum + line.amount, 0));
      }
      await repository.update(item.id, {
        commissionAmount: commission,
        commissionAgreementId: agreement?.id ?? null,
        commissionAgreementVersion: agreement?.version ?? null,
        vendorPayableAmount: vendorPayableFor(item.listedAmount, item.vendorCardDiscountAmount, commission),
      });
    }
  }

  private async assignPaidShares(em: EntityManager, orderId: string, orderTotal: number): Promise<void> {
    const repository = em.getRepository(WholesaleOrderItem);
    const items = await repository.find({ where: { orderId } });
    const shares = allocatePaidShares(
      items.map((item) => ({ id: item.id, lineTotal: item.lineTotal })),
      orderTotal,
    );
    for (const item of items) {
      await repository.update(item.id, { paidAmount: shares.get(item.id) ?? 0 });
    }
  }

  async getForUser(buyerUserId: string, orderId: string): Promise<WholesaleOrder> {
    const order = await this.findOrFail(orderId);
    if (order.buyerUserId !== buyerUserId) {
      throw new ForbiddenException('This order does not belong to you');
    }
    return order;
  }

  async findOrFail(orderId: string): Promise<WholesaleOrder> {
    const order = await this.ordersRepository.findOne({
      where: { id: orderId },
      relations: ORDER_RELATIONS,
    });
    if (!order) {
      throw new NotFoundException('Wholesale order not found');
    }
    return order;
  }

  async updateStatus(
    orderId: string,
    nextStatus: OrderStatus,
    actorUserId: string,
    note?: string,
    restock = true,
  ): Promise<WholesaleOrder> {
    await this.dataSource.transaction((em) =>
      this.applyStatusChange(em, orderId, nextStatus, actorUserId, note, restock),
    );
    if (nextStatus === OrderStatus.CANCELLED || nextStatus === OrderStatus.RETURNED) {
      // Reversal events are sent only after the commit. Best effort: a failure stays pending.
      await this.commissionOutbox.dispatchAfterCommit();
    }
    return this.findOrFail(orderId);
  }

  /**
   * Row-locked and transactional, like the retail order transitions: two concurrent cancellations
   * of the same order cannot both restore stock.
   */
  private async applyStatusChange(
    em: EntityManager,
    orderId: string,
    nextStatus: OrderStatus,
    actorUserId: string,
    note: string | undefined,
    restock: boolean,
  ): Promise<void> {
    const order = await em.getRepository(WholesaleOrder).findOne({
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) {
      throw new NotFoundException('Wholesale order not found');
    }
    const items = await em.getRepository(WholesaleOrderItem).find({ where: { orderId } });

    const allowed = ALLOWED_STATUS_TRANSITIONS[order.status];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(`Cannot move an order from ${order.status} to ${nextStatus}`);
    }

    if (nextStatus === OrderStatus.CANCELLED) {
      if (!CANCELLABLE_STATUSES.includes(order.status)) {
        throw new BadRequestException('This order can no longer be cancelled');
      }
      for (const item of items) {
        await this.inventoryService.voidSale(
          item.productVariantId,
          item.branchId,
          item.quantity,
          actorUserId,
          `Wholesale order ${order.orderNumber} cancelled`,
          em,
        );
      }
    } else if (nextStatus === OrderStatus.RETURNED) {
      for (const item of items) {
        await this.inventoryService.recordReturn(
          item.productVariantId,
          item.branchId,
          item.quantity,
          restock,
          actorUserId,
          `Wholesale order ${order.orderNumber} returned`,
          em,
        );
      }
    }

    if (nextStatus === OrderStatus.CANCELLED || nextStatus === OrderStatus.RETURNED) {
      await this.commissionService.reverseForOrder(order.id, em);
      await this.commissionLedger.reverseForOrder(em, order.id);
      await this.vendorCommission.reverseItemsForOrder(em, order.id);
    }

    // A paid order cancelled or returned as a whole gets one refund per line, awaiting approval and a bank transfer.
    if (
      (nextStatus === OrderStatus.CANCELLED || nextStatus === OrderStatus.RETURNED) &&
      order.paymentStatus === PaymentStatus.PAID
    ) {
      await this.refundsService.createForLines(em, {
        orderChannel: CommissionChannel.WHOLESALE,
        orderId: order.id,
        source: nextStatus === OrderStatus.CANCELLED ? RefundSource.CANCELLATION : RefundSource.RETURN,
        returnRequestId: null,
        reason: `Wholesale order ${order.orderNumber} ${nextStatus}`,
        requestedBy: actorUserId,
        lines: items.map((item) => ({ orderItemId: item.id, amount: item.paidAmount ?? 0 })),
      });
    }

    const orders = em.getRepository(WholesaleOrder);
    // Cash on delivery is collected at the door, so the order is paid once it is delivered.
    const codCollected =
      nextStatus === OrderStatus.DELIVERED &&
      order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY &&
      order.paymentStatus === PaymentStatus.UNPAID;
    await orders.update(order.id, {
      status: nextStatus,
      ...(codCollected
          ? { paymentStatus: PaymentStatus.PAID }
          : {}),
    });
    await em.getRepository(WholesaleOrderStatusHistory).save(
      em.getRepository(WholesaleOrderStatusHistory).create({
        orderId: order.id,
        status: nextStatus,
        note: note ?? null,
        actorUserId,
      }),
    );
  }
}
