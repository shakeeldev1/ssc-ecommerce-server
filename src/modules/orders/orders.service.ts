import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm';
import {
  allVendorLinesAccepted,
  isAwaitingVendorAcceptance,
  linesOwnedBy,
  onlyOwnedBy,
} from '@/modules/orders/utils/vendor-acceptance.util';
import { escapeLike } from '@/common/utils/escape-like.util';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { OrderListRow } from '@/modules/orders/interfaces/order-list-row.interface';
import { DAY_MS, pakistanDayStart } from '@/modules/orders/utils/pakistan-day.util';
import { Configuration } from '@/config/configuration';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { findUnpurchasableVariantIds } from '@/modules/catalog/utils/purchasability.util';
import { VendorAnalytics } from '@/modules/orders/interfaces/vendor-analytics.interface';
import { CardDiscountsService } from '@/modules/card-discounts/card-discounts.service';
import { CardDiscountType } from '@/modules/card-discounts/enums/card-discount-type.enum';
import { CartService } from '@/modules/cart/cart.service';
import { CommissionService } from '@/modules/commission/commission.service';
import { CommissionAgreementsService } from '@/modules/commission-engine/services/commission-agreements.service';
import { CommissionLedgerService } from '@/modules/commission-engine/services/commission-ledger.service';
import { CommissionOutboxService } from '@/modules/commission-engine/services/commission-outbox.service';
import { VendorCommissionService } from '@/modules/commission-engine/services/vendor-commission.service';
import { vendorCardDiscountFor, vendorPayableFor } from '@/modules/orders/utils/vendor-line-pricing';
import { CommissionChannel } from '@/modules/commission/enums/commission-channel.enum';
import { CouponsService } from '@/modules/coupons/coupons.service';
import { CheckoutDto } from '@/modules/orders/dto/checkout.dto';
import {
  ListOrdersQueryDto,
  OrderScope,
  OrderSort,
} from '@/modules/orders/dto/list-orders-query.dto';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { OrderStatusHistory } from '@/modules/orders/entities/order-status-history.entity';
import { OrderItemFulfillmentHistory } from '@/modules/orders/entities/order-item-fulfillment-history.entity';
import { buildOrderProgress, OrderProgress } from '@/modules/orders/utils/order-progress.util';
import { Order } from '@/modules/orders/entities/order.entity';
import {
  ALLOWED_STATUS_TRANSITIONS,
  CANCELLABLE_STATUSES,
  OrderStatus,
} from '@/modules/orders/enums/order-status.enum';
import { PaymentMethod } from '@/modules/orders/enums/payment-method.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';
import { generateOrderNumber } from '@/modules/orders/utils/generate-order-number.util';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { allocatePaidShares } from '@/modules/refunds/refund-allocation';
import { RefundSource } from '@/modules/returns/entities/refund.entity';
import { matchesOrderContact } from '@/modules/orders/utils/match-order-contact.util';
import {
  adminMoveBlockReason,
  allLinesShipped,
  hasVendorLines,
} from '@/modules/orders/utils/order-line-rules.util';
import { TrackedOrderView } from '@/modules/orders/interfaces/tracked-order-view.interface';
import {
  FULFILLMENT_RANK,
  OrderItemFulfillmentStatus,
} from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import {
  VendorOrderDetail,
  VendorOrderView,
} from '@/modules/orders/interfaces/vendor-order-view.interface';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { TaxService } from '@/modules/tax/tax.service';
import { VendorsService } from '@/modules/vendors/vendors.service';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';
import { VendorOrdersQueryDto } from '@/modules/orders/dto/vendor-orders-query.dto';
import {
  branchesOf,
  summariseLines,
  toVendorLine,
  vendorLinesOf,
} from '@/modules/orders/utils/vendor-order-view.util';
import { SaleAttributionService } from '@/modules/sale-attribution/sale-attribution.service';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { User } from '@/modules/users/entities/user.entity';

const ORDER_RELATIONS = { items: true, statusHistory: true };

const TRACK_ORDER_NOT_FOUND_MESSAGE = 'No order matches the details you entered';

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/** Orders in these states are not counted as revenue on vendor dashboards. */
const NON_REVENUE_STATUSES: readonly OrderStatus[] = [OrderStatus.CANCELLED, OrderStatus.RETURNED];

/** Vendors can only fulfil lines of an order that has been paid for and is not closed. */
const FULFILLABLE_ORDER_STATUSES: readonly OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
];

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly ordersRepository: Repository<Order>,
    @InjectRepository(OrderItem)
    private readonly orderItemsRepository: Repository<OrderItem>,
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    @InjectRepository(SmartCard)
    private readonly smartCardsRepository: Repository<SmartCard>,
    @InjectRepository(StudentProfile)
    private readonly studentProfilesRepository: Repository<StudentProfile>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly vendorsService: VendorsService,
    private readonly vendorBranchesService: VendorBranchesService,
    private readonly cartService: CartService,
    private readonly inventoryService: InventoryService,
    private readonly couponsService: CouponsService,
    private readonly cardDiscountsService: CardDiscountsService,
    private readonly commissionService: CommissionService,
    private readonly taxService: TaxService,
    private readonly saleAttributionService: SaleAttributionService,
    private readonly notificationsService: NotificationsService,
    private readonly configService: ConfigService<Configuration, true>,
    private readonly dataSource: DataSource,
    private readonly auditLogService: AuditLogService,
    private readonly refundsService: RefundsService,
    private readonly commissionAgreements: CommissionAgreementsService,
    private readonly commissionLedger: CommissionLedgerService,
    private readonly commissionOutbox: CommissionOutboxService,
    private readonly vendorCommission: VendorCommissionService,
  ) {}

  private isPaymentStubAllowed(): boolean {
    return this.configService.get('payments', { infer: true }).allowStub;
  }

  /** Throws if any cart line is no longer purchasable (product or vendor state changed). */
  private async assertCartPurchasable(em: EntityManager, variantIds: string[]): Promise<void> {
    const variants = await em.getRepository(ProductVariant).find({
      where: { id: In(variantIds) },
      relations: { product: { vendor: true } },
    });
    const unavailable = findUnpurchasableVariantIds(variants, variantIds);
    if (unavailable.length > 0) {
      throw new ConflictException({
        message: 'Some items in your cart are no longer available. Please review your cart.',
        unavailableVariantIds: unavailable,
      });
    }
  }

  async checkout(userId: string, dto: CheckoutDto, idempotencyKey?: string): Promise<Order> {
    if (dto.paymentMethod === PaymentMethod.ONLINE_STUB && !this.isPaymentStubAllowed()) {
      throw new BadRequestException(
        'Online payment is not available yet. Please choose cash on delivery.',
      );
    }

    if (idempotencyKey) {
      const existing = await this.ordersRepository.findOne({ where: { userId, idempotencyKey } });
      if (existing) {
        return this.findOrFail(existing.id);
      }
    }

    let order: Order;
    try {
      order = await this.dataSource.transaction((em) =>
        this.placeOrder(em, userId, dto, idempotencyKey ?? null),
      );
    } catch (error) {
      // A concurrent request with the same key may have committed first. This attempt then fails
      // (unique violation, or an empty cart since the first one cleared it), so return that order.
      if (idempotencyKey) {
        const existing = await this.ordersRepository.findOne({ where: { userId, idempotencyKey } });
        if (existing) {
          return this.findOrFail(existing.id);
        }
      }
      throw error;
    }

    // Only orders paid with a card have a holder to attribute. Attribution never blocks an order.
    if (order.smartCardNumber) {
      await this.saleAttributionService.attributeSale('order', order.id, order.smartCardNumber);
    }

    // Sends the commission events this checkout queued (design 16.2). Best effort: pending events are retried.
    await this.commissionOutbox.dispatchAfterCommit();

    // Emails go out only after the order has committed. A failed email never fails checkout.
    const placed = await this.findOrFail(order.id);
    await this.notificationsService.orderPlaced(order.id);
    const vendorIds = Array.from(
      new Set(placed.items.map((item) => item.vendorId).filter((id): id is string => !!id)),
    );
    for (const vendorId of vendorIds) {
      await this.notificationsService.vendorOrderReceived(order.id, vendorId);
    }

    return placed;
  }

  /**
   * Reserves a cart line's stock. A shortfall names the product and its options, so the shopper knows
   * which line to reduce; the surrounding transaction rolls back as before.
   */
  private async reserveOrExplain(
    item: {
      productVariantId: string;
      quantity: number;
      productVariant: { sku: string; attributes: Record<string, string>; product?: { name: string } | null };
    },
    em: EntityManager,
  ) {
    try {
      return await this.inventoryService.reserveForLine(item.productVariantId, item.quantity, em);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      const name = item.productVariant.product?.name ?? item.productVariant.sku;
      const options = Object.values(item.productVariant.attributes ?? {}).join(' / ');
      const label = options ? `${name} (${options})` : name;
      throw new BadRequestException(
        `Not enough stock for ${label}. Please reduce its quantity in your cart.`,
      );
    }
  }

  /** All writes for a checkout go through `em`, so a failure part-way leaves no order and no stock change. */
  private async placeOrder(
    em: EntityManager,
    userId: string,
    dto: CheckoutDto,
    idempotencyKey: string | null,
  ): Promise<Order> {
    // Serialises concurrent checkouts of the same cart: the second waits here, then finds it empty.
    await this.cartService.lockCart(userId, em);
    const cart = await this.cartService.getSummary(userId, em);
    if (cart.items.length === 0) {
      throw new BadRequestException('Your cart is empty');
    }

    if (dto.campaignCode && !(await this.commissionService.isKnownCampaignCode(dto.campaignCode))) {
      throw new BadRequestException('That campaign code is not valid');
    }

    // Products can be unapproved, deactivated or unlisted after they were added to the cart.
    await this.assertCartPurchasable(
      em,
      cart.items.map((item) => item.productVariantId),
    );

    // Automatic Smart Card discount (admin-set rate per holder type:
    // school-linked student vs individual) on card-discount-eligible lines.
    // Vendor-funded card discounts (design 16.1): only when the buyer has an active card.
    const holder = await this.cardDiscountsService.resolveActiveHolder(userId);
    const vendorCardDiscountByItem = new Map<string, number>();
    for (const item of cart.items) {
      const product = item.productVariant.product;
      vendorCardDiscountByItem.set(
        item.id,
        vendorCardDiscountFor({
          listedAmount: roundMoney(item.productVariant.price * item.quantity),
          vendorId: product?.vendorId ?? null,
          cardDiscountPercent: product?.vendorCardDiscountPercent ?? null,
          cardHolderPresent: holder !== null,
        }),
      );
    }
    const vendorCardDiscountAmount = roundMoney(
      [...vendorCardDiscountByItem.values()].reduce((sum, value) => sum + value, 0),
    );

    const cardDiscount = await this.cardDiscountsService.computeForUser(
      userId,
      cart.items.map((item) => ({
        unitPrice: item.productVariant.price,
        quantity: item.quantity,
        // Vendor products never get the platform card discount (section 16.1).
        isEligible:
          (item.productVariant.product?.isStudentDiscountEligible ?? false) &&
          !item.productVariant.product?.vendorId,
        categoryId: item.productVariant.product?.categoryId ?? null,
      })),
    );
    const cardDiscountAmount = cardDiscount.discountAmount;
    const isStudent = await this.cardDiscountsService.isVerifiedSchoolStudent(userId);

    // Fetch card metadata (number, expiry, holder name) when a card discount applied.
    let smartCardNumber: string | null = null;
    let cardExpiresAt: Date | null = null;
    let cardHolderName: string | null = null;
    const cardUsed = cardDiscountAmount > 0 || vendorCardDiscountAmount > 0;
    const cardHolderNumber = cardDiscount.eligibility?.cardNumber ?? holder?.cardNumber ?? null;
    const cardHolderType = cardDiscount.eligibility?.holderType ?? holder?.holderType ?? null;

    if (cardUsed && cardHolderNumber) {
      smartCardNumber = cardHolderNumber;

      // Get card expiry and holder info.
      const smartCard = await this.smartCardsRepository.findOne({
        where: { cardNumber: cardHolderNumber },
        relations: { studentProfile: true },
      });

      if (smartCard) {
        cardExpiresAt = smartCard.expiresAt;

        // Card holder name: institution for students, user name for individuals.
        if (cardHolderType === ExternalHolderType.STUDENT && smartCard.studentProfile) {
          cardHolderName =
            smartCard.studentProfile.externalInstitutionName ||
            smartCard.studentProfile.institution?.name ||
            null;
        } else {
          const user = await this.usersRepository.findOne({ where: { id: userId } });
          cardHolderName = user?.fullName ?? null;
        }
      }
    }

    let discountAmount = 0;
    let appliedCouponId: string | null = null;
    if (dto.couponCode) {
      const evaluation = await this.couponsService.evaluate(
        dto.couponCode,
        userId,
        // Coupons apply to what's left after the card discounts (platform and vendor-funded).
        Math.max(0, cart.subtotal - cardDiscountAmount - vendorCardDiscountAmount),
        isStudent,
      );
      discountAmount = evaluation.discountAmount;
      appliedCouponId = evaluation.coupon.id;
    }

    const shippingAmount = 0;
    // Rounded to money scale: float sums of line prices would otherwise leak into the in-memory total used for notifications.
    const taxableAmount = roundMoney(
      Math.max(0, cart.subtotal - cardDiscountAmount - vendorCardDiscountAmount - discountAmount),
    );
    const taxBreakdown = this.taxService.computeTax(taxableAmount);
    const taxAmount = taxBreakdown.totalTax;
    const totalAmount = roundMoney(Math.max(0, taxableAmount + shippingAmount + taxAmount));

    // Any shortfall throws here and the whole transaction rolls back, so no partial stock is kept.
    // Each line is filled from the branch that holds it; the branch is kept on the order line.
    const lineBranchIds = new Map<string, string | null>();
    for (const item of cart.items) {
      const reservation = await this.reserveOrExplain(item, em);
      await this.inventoryService.consumeReservation(reservation.id, em);
      lineBranchIds.set(item.id, reservation.branchId);
    }

    const isOnlinePaid = dto.paymentMethod === PaymentMethod.ONLINE_STUB;
    const orderNumber = generateOrderNumber();
    const orders = em.getRepository(Order);
    const order = await orders.save(
      orders.create({
        idempotencyKey,
        orderNumber,
        invoiceNumber: `INV-${orderNumber}`,
        userId,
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
        subtotal: cart.subtotal,
        discountAmount,
        cardDiscountAmount,
        vendorCardDiscountAmount,
        // A single percentage offer is shown as its percentage on the order; otherwise there is no single rate.
        cardDiscountPercent:
          cardDiscount.appliedOffers.length === 1 &&
          cardDiscount.appliedOffers[0].discountType === CardDiscountType.PERCENT
            ? cardDiscount.appliedOffers[0].value
            : null,
        cardHolderType: cardUsed ? (cardHolderType ?? null) : null,
        appliedOffers: cardDiscount.appliedOffers.length ? cardDiscount.appliedOffers : null,
        smartCardNumber,
        cardExpiresAt,
        cardHolderName,
        shippingAmount,
        taxAmount,
        taxBreakdown,
        totalAmount,
        couponCode: dto.couponCode ?? null,
        campaignCode: dto.campaignCode ?? null,
      }),
    );

    // Records each offer used on this order, and re-checks budgets inside this transaction.
    await this.cardDiscountsService.recordUsages(em, order.id, userId, cardDiscount.appliedOffers);

    const orderItems = em.getRepository(OrderItem);
    // Each line's paid share of the order total, so a later return or cancellation refunds exactly what was paid.
    const paidShares = allocatePaidShares(
      cart.items.map((item) => ({
        id: item.id,
        lineTotal: roundMoney(item.productVariant.price * item.quantity),
      })),
      totalAmount,
    );
    const savedItems = await orderItems.save(
      cart.items.map((item) =>
        orderItems.create({
          orderId: order.id,
          productVariantId: item.productVariantId,
          vendorId: item.productVariant.product?.vendorId ?? null,
          branchId: lineBranchIds.get(item.id) ?? null,
          productName: item.productVariant.product?.name ?? item.productVariant.sku,
          sku: item.productVariant.sku,
          variantAttributes: item.productVariant.attributes,
          unitPrice: item.productVariant.price,
          quantity: item.quantity,
          lineTotal: roundMoney(item.productVariant.price * item.quantity),
          listedAmount: roundMoney(item.productVariant.price * item.quantity),
          vendorCardDiscountAmount: vendorCardDiscountByItem.get(item.id) ?? 0,
          paidAmount: paidShares.get(item.id) ?? 0,
        }),
      ),
    );

    await em.getRepository(OrderStatusHistory).save(
      em.getRepository(OrderStatusHistory).create({
        orderId: order.id,
        status: order.status,
        note: 'Order placed',
        actorUserId: userId,
      }),
    );

    if (appliedCouponId) {
      await this.couponsService.redeem(appliedCouponId, userId, order.id, em);
    }

    await this.cartService.clear(userId, em);

    // Commission per vendor line (design 16.1): the base is each line's listed price, and the
    // vendor receives listed - vendor card discount - commission. Platform-owned lines carry none.
    for (const saved of savedItems) {
      if (!saved.vendorId || saved.listedAmount === null) continue;
      const agreement = await this.commissionAgreements.findCurrent('vendor', saved.vendorId, em);
      let commission = 0;
      if (agreement) {
        const allocation = await this.commissionLedger.recordOrderItem(
          em,
          {
            id: saved.id,
            orderId: order.id,
            vendorId: saved.vendorId,
            listedAmount: saved.listedAmount,
          },
          agreement,
        );
        commission = roundMoney(allocation.lines.reduce((sum, line) => sum + line.amount, 0));
      }
      await orderItems.update(
        { id: saved.id },
        {
          commissionAmount: commission,
          commissionAgreementId: agreement?.id ?? null,
          commissionAgreementVersion: agreement?.version ?? null,
          vendorPayableAmount: vendorPayableFor(
            saved.listedAmount,
            saved.vendorCardDiscountAmount,
            commission,
          ),
        },
      );
    }

    return order;
  }

  async listMine(userId: string, query: ListOrdersQueryDto): Promise<PaginatedResult<Order>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.ordersRepository.findAndCount({
      where: query.status ? { userId, status: query.status } : { userId },
      relations: ORDER_RELATIONS,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  /**
   * Super admin order list. Each order is returned with how many of its lines are store-owned and how
   * many belong to vendors, so mixed orders are clear. The scope filter keeps only orders that have at
   * least one line in that scope.
   */
  async listAll(query: ListOrdersQueryDto): Promise<PaginatedResult<OrderListRow>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const builder = this.ordersRepository
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'items')
      .leftJoinAndSelect('order.statusHistory', 'statusHistory')
      .leftJoin('users', 'user', 'user.id = order.user_id')
      .where('1 = 1');

    if (query.status) builder.andWhere('order.status = :status', { status: query.status });
    if (query.paymentStatus) {
      builder.andWhere('order.payment_status = :paymentStatus', {
        paymentStatus: query.paymentStatus,
      });
    }
    if (query.search?.trim()) {
      const search = `%${escapeLike(query.search.trim().toLowerCase())}%`;
      builder.andWhere(
        '(LOWER(order.order_number) LIKE :search OR LOWER(order.invoice_number) LIKE :search OR LOWER(user.full_name) LIKE :search OR LOWER(user.email) LIKE :search)',
        { search },
      );
    }

    const scope = query.scope ?? OrderScope.ALL;
    if (scope === OrderScope.STORE) {
      builder.andWhere(
        'EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = order.id AND oi.vendor_id IS NULL)',
      );
    } else if (scope === OrderScope.VENDOR) {
      if (query.vendorId) {
        builder.andWhere(
          'EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = order.id AND oi.vendor_id = :vendorId)',
          { vendorId: query.vendorId },
        );
      } else {
        builder.andWhere(
          'EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = order.id AND oi.vendor_id IS NOT NULL)',
        );
      }
    }

    // Dates are Pakistan calendar days: from the start of "from" up to the end of "to".
    if (query.from)
      builder.andWhere('order.created_at >= :from', { from: pakistanDayStart(query.from) });
    if (query.to) {
      builder.andWhere('order.created_at < :to', {
        to: new Date(pakistanDayStart(query.to).getTime() + DAY_MS),
      });
    }

    switch (query.sort ?? OrderSort.NEWEST) {
      case OrderSort.OLDEST:
        builder.orderBy('order.created_at', 'ASC');
        break;
      case OrderSort.TOTAL_DESC:
        builder.orderBy('order.total_amount', 'DESC');
        break;
      case OrderSort.TOTAL_ASC:
        builder.orderBy('order.total_amount', 'ASC');
        break;
      default:
        builder.orderBy('order.created_at', 'DESC');
    }
    builder.addOrderBy('order.id', 'DESC');

    const [orders, total] = await builder
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const items: OrderListRow[] = orders.map((order) => {
      const storeLineCount = order.items.filter((item) => item.vendorId === null).length;
      return {
        ...order,
        storeLineCount,
        vendorLineCount: order.items.length - storeLineCount,
      };
    });
    return { items, total, page, limit };
  }

  /** The product-variant ids that belong to this user's approved vendor account. */
  private async vendorVariantIds(
    userId: string,
  ): Promise<{ vendorId: string; variantIds: string[] }> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const products = await this.productsRepository.find({
      where: { vendorId },
      select: { id: true },
    });
    if (products.length === 0) {
      return { vendorId, variantIds: [] };
    }
    const variants = await this.variantsRepository.find({
      where: { productId: In(products.map((p) => p.id)) },
      select: { id: true },
    });
    return { vendorId, variantIds: variants.map((v) => v.id) };
  }

  /** Orders that contain at least one of the vendor's products, trimmed to their own items. */
  async listForVendor(
    userId: string,
    query: VendorOrdersQueryDto,
  ): Promise<PaginatedResult<VendorOrderView>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    if (query.branchId) {
      await this.vendorBranchesService.assertBranchOfVendor(query.branchId, vendorId);
    }

    // Orders that include one of the vendor's items, with every filter applied in SQL.
    const base = this.ordersRepository
      .createQueryBuilder('order')
      .innerJoin('order_items', 'oi', 'oi.order_id = order.id')
      .where('oi.vendor_id = :vendorId', { vendorId });

    if (query.branchId) base.andWhere('oi.branch_id = :branchId', { branchId: query.branchId });
    if (query.status) base.andWhere('order.status = :status', { status: query.status });
    if (query.paymentStatus) {
      base.andWhere('order.payment_status = :paymentStatus', {
        paymentStatus: query.paymentStatus,
      });
    }
    // Dates are Pakistan calendar days: from the start of "from" up to the end of "to".
    if (query.from) {
      base.andWhere('order.created_at >= :from', { from: pakistanDayStart(query.from) });
    }
    if (query.to) {
      base.andWhere('order.created_at < :to', {
        to: new Date(pakistanDayStart(query.to).getTime() + DAY_MS),
      });
    }
    if (query.search?.trim()) {
      const search = `%${escapeLike(query.search.trim().toLowerCase())}%`;
      base.andWhere(
        "(LOWER(order.order_number) LIKE :search OR LOWER(order.shipping_address ->> 'fullName') LIKE :search)",
        { search },
      );
    }

    // Total and the requested page are both computed in SQL; nothing is loaded for other pages.
    const countRow = await base
      .clone()
      .select('COUNT(DISTINCT order.id)', 'count')
      .getRawOne<{ count: string }>();
    const total = Number(countRow?.count ?? 0);

    const pageRows = await base
      .clone()
      .select('order.id', 'id')
      .addSelect('MAX(order.created_at)', 'created_at')
      .groupBy('order.id')
      .orderBy('created_at', 'DESC')
      .addOrderBy('order.id', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<{ id: string }>();

    const pageIds = pageRows.map((row) => row.id);
    if (pageIds.length === 0) {
      return { items: [], total, page, limit };
    }

    const orders = await this.ordersRepository.find({
      where: { id: In(pageIds) },
      relations: { items: { branch: true } },
    });
    const byId = new Map(orders.map((order) => [order.id, order]));

    const items: VendorOrderView[] = pageIds
      .map((id) => byId.get(id))
      .filter((order): order is Order => Boolean(order))
      .map((order) => this.toVendorOrderView(order, vendorId, query.branchId ?? null));

    return { items, total, page, limit };
  }

  /** One order as a vendor sees it: their own lines (one branch's, if asked), their money, the branches. */
  private toVendorOrderView(
    order: Order,
    vendorId: string,
    branchId: string | null,
  ): VendorOrderView {
    const lines = vendorLinesOf(order.items, vendorId, branchId).map(toVendorLine);
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      shippingAddress: order.shippingAddress,
      createdAt: order.createdAt,
      items: lines,
      branches: branchesOf(lines),
      ...summariseLines(lines),
    };
  }

  /** Full vendor view of one order that contains the vendor's products, with its status history. */
  async getVendorOrder(userId: string, orderId: string): Promise<VendorOrderDetail> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const order = await this.ordersRepository.findOne({
      where: { id: orderId },
      relations: { items: { branch: true }, statusHistory: true },
    });
    if (!order || vendorLinesOf(order.items, vendorId, null).length === 0) {
      throw new NotFoundException('Order not found');
    }

    const history = [...order.statusHistory].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
    return {
      ...this.toVendorOrderView(order, vendorId, null),
      invoiceNumber: order.invoiceNumber,
      paymentMethod: order.paymentMethod,
      statusHistory: history.map((entry) => ({
        status: entry.status,
        note: entry.note,
        createdAt: entry.createdAt,
      })),
    };
  }

  /** A vendor advances fulfillment on one of their own line items (forward only). */
  async updateItemFulfillment(
    userId: string,
    orderId: string,
    itemId: string,
    status: OrderItemFulfillmentStatus,
  ): Promise<OrderItem> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const item = await this.orderItemsRepository.findOne({ where: { id: itemId, orderId } });
    if (!item) {
      throw new NotFoundException('Order item not found');
    }
    if (item.vendorId === null || item.vendorId !== vendorId) {
      throw new ForbiddenException('This item does not belong to your catalogue');
    }
    return this.moveItemFulfillment(userId, orderId, item, status);
  }

  /** Admin marks one store-owned line packed or shipped, on an order that also has vendor lines. */
  async updateStoreItemFulfillment(
    actorUserId: string,
    orderId: string,
    itemId: string,
    status: OrderItemFulfillmentStatus,
  ): Promise<OrderItem> {
    const lines = await this.orderItemsRepository.find({ where: { orderId } });
    const item = lines.find((line) => line.id === itemId);
    if (!item) {
      throw new NotFoundException('Order item not found');
    }
    if (item.vendorId !== null) {
      throw new BadRequestException('Vendor lines are packed and dispatched by the vendor');
    }
    if (!hasVendorLines(lines)) {
      throw new BadRequestException(
        'Line packing applies to orders with vendor lines. Use the order status for this order.',
      );
    }
    return this.moveItemFulfillment(actorUserId, orderId, item, status);
  }

  /** Moves one line forward, records it, and ships the order once every line has shipped. */
  private async moveItemFulfillment(
    actorUserId: string,
    orderId: string,
    item: OrderItem,
    status: OrderItemFulfillmentStatus,
  ): Promise<OrderItem> {
    const order = await this.ordersRepository.findOneOrFail({ where: { id: orderId } });
    if (!FULFILLABLE_ORDER_STATUSES.includes(order.status)) {
      throw new BadRequestException(
        'Items can only be fulfilled for confirmed, processing or shipped orders',
      );
    }
    if (FULFILLMENT_RANK[status] < FULFILLMENT_RANK[item.fulfillmentStatus]) {
      throw new BadRequestException('Fulfillment can only move forward');
    }

    // Conditional on the status read above, so two requests cannot both apply.
    const result = await this.orderItemsRepository.update(
      { id: item.id, fulfillmentStatus: item.fulfillmentStatus },
      { fulfillmentStatus: status },
    );
    if (!result.affected) {
      throw new ConflictException(
        'This item was updated while you were working on it. Reload and try again.',
      );
    }

    // One row per move, so the customer's tracking page can show when this line was packed or shipped.
    const fulfillmentHistory = this.dataSource.getRepository(OrderItemFulfillmentHistory);
    await fulfillmentHistory.save(
      fulfillmentHistory.create({ orderItemId: item.id, orderId, status, actorUserId }),
    );

    await this.auditLogService.record({
      actorUserId,
      action: 'order_item.fulfillment_updated',
      entityName: 'OrderItem',
      entityId: item.id,
      previousValue: { fulfillmentStatus: item.fulfillmentStatus },
      newValue: {
        fulfillmentStatus: status,
        orderId,
        lineOwner: item.vendorId === null ? 'store' : 'vendor',
      },
    });

    if (status === OrderItemFulfillmentStatus.SHIPPED) {
      await this.shipWhenAllLinesShipped(orderId, actorUserId);
    }

    return this.orderItemsRepository.findOneByOrFail({ id: item.id });
  }

  /**
   * Ships an order with vendor lines once every line has shipped. Vendors and the store each mark
   * their own lines, so the order moves on without a manual status change.
   */
  private async shipWhenAllLinesShipped(orderId: string, actorUserId: string): Promise<void> {
    const shipped = await this.dataSource.transaction(async (em) => {
      const order = await em.getRepository(Order).findOne({
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !order ||
        (order.status !== OrderStatus.CONFIRMED && order.status !== OrderStatus.PROCESSING)
      ) {
        return false;
      }
      const lines = await em.getRepository(OrderItem).find({ where: { orderId } });
      if (!hasVendorLines(lines) || !allLinesShipped(lines)) {
        return false;
      }
      const note = 'Every line has shipped';
      if (order.status === OrderStatus.CONFIRMED) {
        await this.applyStatusChange(
          em,
          orderId,
          OrderStatus.PROCESSING,
          actorUserId,
          note,
          true,
          false,
        );
      }
      await this.applyStatusChange(
        em,
        orderId,
        OrderStatus.SHIPPED,
        actorUserId,
        note,
        true,
        false,
      );
      return true;
    });

    // The dispatch email goes out only after the change has committed.
    if (shipped) {
      await this.notificationsService.orderDispatched(orderId);
    }
  }

  /** Dashboard analytics for the current vendor: catalogue + order/revenue aggregates. */
  async getVendorAnalytics(userId: string): Promise<VendorAnalytics> {
    const { vendorId, variantIds } = await this.vendorVariantIds(userId);

    const [products, activeProducts, pendingApproval] = await Promise.all([
      this.productsRepository.count({ where: { vendorId } }),
      this.productsRepository.count({ where: { vendorId, isActive: true } }),
      this.productsRepository.count({
        where: { vendorId, approvalStatus: ProductApprovalStatus.PENDING },
      }),
    ]);

    const emptyStatus = Object.values(OrderStatus).reduce(
      (acc, status) => ({ ...acc, [status]: 0 }),
      {} as Record<OrderStatus, number>,
    );

    if (variantIds.length === 0) {
      return {
        totals: {
          products,
          activeProducts,
          pendingApproval,
          orders: 0,
          revenue: 0,
          itemsToFulfill: 0,
        },
        orderStatusBreakdown: emptyStatus,
        fulfillmentBreakdown: { pending: 0, packed: 0, shipped: 0 },
        monthlyTrend: this.lastSixMonths().map((month) => ({ month, revenue: 0, orders: 0 })),
        topProducts: [],
      };
    }

    const since = new Date();
    since.setMonth(since.getMonth() - 5, 1);
    since.setHours(0, 0, 0, 0);

    const vendorItems = () =>
      this.orderItemsRepository
        .createQueryBuilder('oi')
        .where('oi.product_variant_id IN (:...variantIds)', { variantIds });

    const [statusRows, fulfillmentRows, trendRows, topRows] = await Promise.all([
      vendorItems()
        .innerJoin('orders', 'o', 'o.id = oi.order_id')
        .select('o.status', 'status')
        .addSelect('COUNT(DISTINCT o.id)::int', 'orders')
        .addSelect('COALESCE(SUM(oi.line_total), 0)::float', 'revenue')
        .groupBy('o.status')
        .getRawMany<{ status: OrderStatus; orders: number; revenue: number }>(),
      vendorItems()
        .select('oi.fulfillment_status', 'status')
        .addSelect('COUNT(*)::int', 'count')
        .groupBy('oi.fulfillment_status')
        .getRawMany<{ status: string; count: number }>(),
      vendorItems()
        .innerJoin('orders', 'o', 'o.id = oi.order_id')
        .select("to_char(o.created_at, 'YYYY-MM')", 'month')
        .addSelect('COUNT(DISTINCT o.id)::int', 'orders')
        .addSelect('COALESCE(SUM(oi.line_total), 0)::float', 'revenue')
        .andWhere('o.created_at >= :since', { since })
        .andWhere('o.status NOT IN (:...nonRevenueStatuses)', {
          nonRevenueStatuses: NON_REVENUE_STATUSES,
        })
        .groupBy('month')
        .orderBy('month', 'ASC')
        .getRawMany<{ month: string; orders: number; revenue: number }>(),
      vendorItems()
        .innerJoin('orders', 'o', 'o.id = oi.order_id')
        .andWhere('o.status NOT IN (:...nonRevenueStatuses)', {
          nonRevenueStatuses: NON_REVENUE_STATUSES,
        })
        .select('oi.product_name', 'name')
        .addSelect('SUM(oi.quantity)::int', 'quantity')
        .addSelect('COALESCE(SUM(oi.line_total), 0)::float', 'revenue')
        .groupBy('oi.product_name')
        .orderBy('revenue', 'DESC')
        .limit(5)
        .getRawMany<{ name: string; quantity: number; revenue: number }>(),
    ]);

    const orderStatusBreakdown = { ...emptyStatus };
    let orders = 0;
    let revenue = 0;
    for (const row of statusRows) {
      orderStatusBreakdown[row.status] = row.orders;
      orders += row.orders;
      if (!NON_REVENUE_STATUSES.includes(row.status)) {
        revenue += row.revenue;
      }
    }

    const fulfillmentBreakdown = { pending: 0, packed: 0, shipped: 0 };
    for (const row of fulfillmentRows) {
      if (row.status in fulfillmentBreakdown) {
        fulfillmentBreakdown[row.status as keyof typeof fulfillmentBreakdown] = row.count;
      }
    }

    const trendByMonth = new Map(trendRows.map((row) => [row.month, row]));
    const monthlyTrend = this.lastSixMonths().map((month) => ({
      month,
      revenue: roundMoney(trendByMonth.get(month)?.revenue ?? 0),
      orders: trendByMonth.get(month)?.orders ?? 0,
    }));

    return {
      totals: {
        products,
        activeProducts,
        pendingApproval,
        orders,
        revenue: roundMoney(revenue),
        itemsToFulfill: fulfillmentBreakdown.pending + fulfillmentBreakdown.packed,
      },
      orderStatusBreakdown,
      fulfillmentBreakdown,
      monthlyTrend,
      topProducts: topRows.map((row) => ({
        name: row.name,
        quantity: row.quantity,
        revenue: roundMoney(row.revenue),
      })),
    };
  }

  /** The last six 'YYYY-MM' month keys, oldest first. */
  private lastSixMonths(): string[] {
    const months: string[] = [];
    const cursor = new Date();
    cursor.setDate(1);
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(cursor.getFullYear(), cursor.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return months;
  }

  async getForUser(userId: string, orderId: string): Promise<Order> {
    const order = await this.findOrFail(orderId);
    if (order.userId !== userId) {
      throw new ForbiddenException('This order does not belong to you');
    }
    return order;
  }

  /** Admin view of any order, regardless of owner. */
  async getForAdmin(orderId: string): Promise<Order> {
    // Admin sees which branch holds each line, so shipments can be booked per branch.
    const order = await this.ordersRepository.findOne({
      where: { id: orderId },
      relations: { items: { branch: true }, statusHistory: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  /**
   * Public order tracking. A wrong order number and a wrong contact get the same 404, so the
   * endpoint cannot be used to discover which orders exist.
   */
  async trackOrder(orderNumber: string, contact: string): Promise<TrackedOrderView> {
    const order = await this.ordersRepository.findOne({
      where: { orderNumber: orderNumber.trim().toUpperCase() },
      relations: ORDER_RELATIONS,
    });
    const customer = order
      ? await this.usersRepository.findOne({
          where: { id: order.userId },
          select: { email: true },
        })
      : null;

    if (
      !order ||
      !matchesOrderContact(contact, customer?.email ?? null, order.shippingAddress.phone)
    ) {
      throw new NotFoundException(TRACK_ORDER_NOT_FOUND_MESSAGE);
    }

    const history = [...(order.statusHistory ?? [])].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
    const timeline =
      history.length > 0
        ? history.map((entry) => ({ status: entry.status, at: entry.createdAt }))
        : [{ status: order.status, at: order.updatedAt }];

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      placedAt: order.createdAt,
      updatedAt: order.updatedAt,
      itemCount: (order.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
      timeline,
      progress: await this.progressFor(order),
    };
  }

  /**
   * The progress view shown to the customer: the flow steps with times, and each seller's lines with
   * their packed and shipped times, plus courier and tracking details. Holds no seller contact details
   * and no internal notes.
   */
  async progressFor(order: Order): Promise<OrderProgress> {
    const items = order.items ?? [];
    const vendorIds = [
      ...new Set(items.map((item) => item.vendorId).filter((id): id is string => Boolean(id))),
    ];
    const [vendorRows, eventRows, shipmentRows] = await Promise.all([
      vendorIds.length > 0
        ? this.dataSource.query<{ id: string; business_name: string }[]>(
            `SELECT id, business_name FROM vendors WHERE id = ANY($1::uuid[])`,
            [vendorIds],
          )
        : Promise.resolve([]),
      this.dataSource.query<
        { order_item_id: string; status: OrderItemFulfillmentStatus; created_at: Date }[]
      >(
        `SELECT order_item_id, status, created_at FROM order_item_fulfillment_history WHERE order_id = $1`,
        [order.id],
      ),
      this.dataSource.query<
        {
          shipment_number: string;
          tracking_number: string | null;
          status: string;
          courier_name: string;
          vendor_id: string | null;
        }[]
      >(
        `SELECT s.shipment_number, s.tracking_number, s.status, c.name AS courier_name, b.vendor_id
           FROM shipments s
           JOIN courier_companies c ON c.id = s.courier_id
           LEFT JOIN vendor_branches b ON b.id = s.branch_id
          WHERE s.order_id = $1`,
        [order.id],
      ),
    ]);

    return buildOrderProgress({
      orderStatus: order.status,
      placedAt: order.createdAt,
      storeName: this.configService.get('brand', { infer: true }).storeName,
      history: (order.statusHistory ?? []).map((entry) => ({
        status: entry.status,
        createdAt: entry.createdAt,
      })),
      items: items.map((item) => ({
        id: item.id,
        productName: item.productName,
        quantity: item.quantity,
        vendorId: item.vendorId,
        fulfillmentStatus: item.fulfillmentStatus,
        vendorAcceptedAt: item.vendorAcceptedAt ?? null,
      })),
      lineEvents: eventRows.map((row) => ({
        orderItemId: row.order_item_id,
        status: row.status,
        createdAt: new Date(row.created_at),
      })),
      vendorNames: new Map(vendorRows.map((row) => [row.id, row.business_name])),
      shipments: shipmentRows.map((row) => ({
        vendorId: row.vendor_id,
        shipmentNumber: row.shipment_number,
        courierName: row.courier_name,
        trackingNumber: row.tracking_number,
        status: row.status,
      })),
    });
  }

  async findOrFail(orderId: string): Promise<Order> {
    const order = await this.ordersRepository.findOne({
      where: { id: orderId },
      relations: ORDER_RELATIONS,
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  /**
   * Moves an order to delivered once every part of it has been delivered by its courier. Steps the order has
   * not yet taken (confirmed, processing, shipped) are taken in order, so the history stays complete.
   * An order that is already delivered, cancelled or returned is left alone.
   */
  async markDelivered(orderId: string, actorUserId: string, note: string): Promise<void> {
    const delivered = await this.dataSource.transaction(async (em) => {
      const order = await em.getRepository(Order).findOne({
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) return false;
      const steps: Partial<Record<OrderStatus, OrderStatus[]>> = {
        [OrderStatus.CONFIRMED]: [
          OrderStatus.PROCESSING,
          OrderStatus.SHIPPED,
          OrderStatus.DELIVERED,
        ],
        [OrderStatus.PROCESSING]: [OrderStatus.SHIPPED, OrderStatus.DELIVERED],
        [OrderStatus.SHIPPED]: [OrderStatus.DELIVERED],
      };
      for (const next of steps[order.status] ?? []) {
        await this.applyStatusChange(em, orderId, next, actorUserId, note, true, false);
      }
      return (steps[order.status] ?? []).length > 0;
    });

    // The delivery email goes out only after the change has committed.
    if (delivered) {
      await this.notificationsService.orderDelivered(orderId);
    }
  }

  /**
   * Whether the customer may cancel this order now: the status allows it, and no line has been
   * dispatched yet (a shipped line cannot be recalled by cancelling the order).
   */
  isCustomerCancelable(order: Order): boolean {
    return (
      CANCELLABLE_STATUSES.includes(order.status) &&
      (order.items ?? []).every(
        (line) => line.fulfillmentStatus !== OrderItemFulfillmentStatus.SHIPPED,
      )
    );
  }

  /** The customer cancels their own order. Someone else's order looks the same as a missing one. */
  async cancelByCustomer(userId: string, orderId: string, note?: string): Promise<Order> {
    const order = await this.ordersRepository.findOne({
      where: { id: orderId, userId },
      relations: ORDER_RELATIONS,
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (!this.isCustomerCancelable(order)) {
      throw new BadRequestException('This order can no longer be cancelled');
    }
    return this.updateStatus(orderId, OrderStatus.CANCELLED, userId, note ?? 'Cancelled by customer', true, false);
  }

  /**
   * A vendor accepts their own lines on a cash-on-delivery order. The order moves to confirmed only
   * once every vendor on it has accepted. Until then the order stays pending for the vendors who
   * have not acted yet.
   */
  async acceptOwnLines(userId: string, orderId: string): Promise<Order> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    await this.dataSource.transaction(async (em) => {
      const order = await em.getRepository(Order).findOne({
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      const lines = await em.getRepository(OrderItem).find({ where: { orderId } });
      if (linesOwnedBy(lines, vendorId).length === 0) {
        throw new NotFoundException('Order not found');
      }
      if (!isAwaitingVendorAcceptance(order)) {
        throw new BadRequestException('This order is not waiting for vendor acceptance');
      }

      await em.getRepository(OrderItem).update(
        { orderId, vendorId, vendorAcceptedAt: IsNull() },
        { vendorAcceptedAt: new Date() },
      );
      const refreshed = await em.getRepository(OrderItem).find({ where: { orderId } });
      if (allVendorLinesAccepted(refreshed)) {
        await this.applyStatusChange(
          em,
          orderId,
          OrderStatus.CONFIRMED,
          userId,
          'Every vendor accepted their lines',
          true,
          false,
        );
      }
    });
    await this.notificationsService.orderAcceptedByVendor(orderId, vendorId);
    return this.findOrFail(orderId);
  }

  /**
   * A vendor rejects a cash-on-delivery order. Only an order that contains nothing but this vendor's
   * lines can be rejected this way, because cancelling a mixed order would also cancel other vendors'
   * sales. Mixed orders go to an admin.
   */
  async rejectOwnOrder(userId: string, orderId: string, reason?: string): Promise<Order> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const order = await this.ordersRepository.findOne({
      where: { id: orderId },
      relations: ORDER_RELATIONS,
    });
    if (!order || linesOwnedBy(order.items, vendorId).length === 0) {
      throw new NotFoundException('Order not found');
    }
    if (!isAwaitingVendorAcceptance(order)) {
      throw new BadRequestException('This order is not waiting for vendor acceptance');
    }
    if (!onlyOwnedBy(order.items, vendorId)) {
      throw new ConflictException(
        'This order also has lines from other sellers. Ask an admin to cancel it.',
      );
    }
    const note = reason?.trim() ? `Rejected by vendor: ${reason.trim()}` : 'Rejected by vendor';
    return this.updateStatus(orderId, OrderStatus.CANCELLED, userId, note, true, false);
  }

  /** Status change from the admin dashboard. Orders with vendor lines follow the line rules. */
  async updateStatusByAdmin(
    orderId: string,
    nextStatus: OrderStatus,
    actorUserId: string,
    note?: string,
  ): Promise<Order> {
    return this.updateStatus(orderId, nextStatus, actorUserId, note, true, true);
  }

  async updateStatus(
    orderId: string,
    nextStatus: OrderStatus,
    actorUserId: string,
    note?: string,
    restock = true,
    enforceLineRules = false,
  ): Promise<Order> {
    await this.dataSource.transaction((em) =>
      this.applyStatusChange(em, orderId, nextStatus, actorUserId, note, restock, enforceLineRules),
    );

    // Cancel and return queue reversal events; send them now that the change has committed.
    if (nextStatus === OrderStatus.CANCELLED || nextStatus === OrderStatus.RETURNED) {
      await this.commissionOutbox.dispatchAfterCommit();
    }

    // Emails go out only after the change has committed. Cancels cover customer, vendor and admin cancels.
    if (nextStatus === OrderStatus.SHIPPED) {
      await this.notificationsService.orderDispatched(orderId);
    } else if (nextStatus === OrderStatus.DELIVERED) {
      await this.notificationsService.orderDelivered(orderId);
    } else if (nextStatus === OrderStatus.CANCELLED) {
      await this.notificationsService.orderCancelled(orderId);
    }

    return this.findOrFail(orderId);
  }

  private async applyStatusChange(
    em: EntityManager,
    orderId: string,
    nextStatus: OrderStatus,
    actorUserId: string,
    note: string | undefined,
    restock: boolean,
    enforceLineRules: boolean,
  ): Promise<Order> {
    // Row lock: concurrent transitions of one order queue here, then validate against the new status.
    const order = await em.getRepository(Order).findOne({
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    const items = await em.getRepository(OrderItem).find({ where: { orderId } });

    const allowed = ALLOWED_STATUS_TRANSITIONS[order.status];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(`Cannot move an order from ${order.status} to ${nextStatus}`);
    }
    if (enforceLineRules) {
      const blocked = adminMoveBlockReason(order.status, nextStatus, items);
      if (blocked) {
        throw new BadRequestException(blocked);
      }
    }

    if (nextStatus === OrderStatus.CANCELLED) {
      if (!CANCELLABLE_STATUSES.includes(order.status)) {
        throw new BadRequestException('This order can no longer be cancelled');
      }
      // Cancelled before shipment: nothing was ever received by the buyer,
      // so the sale itself is voided rather than recorded as a return.
      for (const item of items) {
        await this.inventoryService.voidSale(
          item.productVariantId,
          item.branchId,
          item.quantity,
          actorUserId,
          `Order ${order.orderNumber} cancelled`,
          em,
        );
      }
    } else if (nextStatus === OrderStatus.RETURNED) {
      // A genuine post-delivery return: the sale stands, stock comes back
      // unless the returns workflow (Phase 7) says this batch is a write-off.
      for (const item of items) {
        await this.inventoryService.recordReturn(
          item.productVariantId,
          item.branchId,
          item.quantity,
          restock,
          actorUserId,
          `Order ${order.orderNumber} returned`,
          em,
        );
      }
    }

    if (nextStatus === OrderStatus.CANCELLED || nextStatus === OrderStatus.RETURNED) {
      await this.commissionService.reverseForOrder(order.id, em);
      // Vendor commission lines and vendor payables (design section 7 and Phase 5). Same transaction.
      await this.commissionLedger.reverseForOrder(em, order.id);
      await this.vendorCommission.reverseItemsForOrder(em, order.id);
    }

    // A paid order that is cancelled or returned as a whole gets one refund per line, each waiting for
    // approval and a manual bank transfer. The order stays 'paid' until those refunds are paid
    // (RefundsService.settleOrderPaymentIfClosed sets 'refunded').
    if (
      (nextStatus === OrderStatus.CANCELLED || nextStatus === OrderStatus.RETURNED) &&
      order.paymentStatus === PaymentStatus.PAID
    ) {
      await this.refundsService.createForLines(em, {
        orderChannel: CommissionChannel.RETAIL,
        orderId: order.id,
        source: nextStatus === OrderStatus.CANCELLED ? RefundSource.CANCELLATION : RefundSource.RETURN,
        returnRequestId: null,
        reason: `Order ${order.orderNumber} ${nextStatus}`,
        requestedBy: actorUserId,
        lines: items.map((item) => ({ orderItemId: item.id, amount: item.paidAmount ?? 0 })),
      });
    }

    const orders = em.getRepository(Order);
    // Cash on delivery is collected at the door, so the order is paid once it is delivered.
    // Without this, a returned COD order never counts as paid and no refund is ever recorded.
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
    await em.getRepository(OrderStatusHistory).save(
      em.getRepository(OrderStatusHistory).create({
        orderId: order.id,
        status: nextStatus,
        note: note ?? null,
        actorUserId,
      }),
    );

    return orders.findOneOrFail({ where: { id: order.id }, relations: ORDER_RELATIONS });
  }
}
