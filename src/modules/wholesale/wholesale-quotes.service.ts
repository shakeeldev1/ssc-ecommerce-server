import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { isProductPurchasable } from '@/modules/catalog/utils/purchasability.util';
import { Product } from '@/modules/catalog/entities/product.entity';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { PaymentMethod } from '@/modules/orders/enums/payment-method.enum';
import { ShippingAddressDto } from '@/modules/orders/dto/shipping-address.dto';
import { PricingService } from '@/modules/pricing/pricing.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { VendorsService } from '@/modules/vendors/vendors.service';
import { CreateQuotationDto } from '@/modules/wholesale/dto/create-quotation.dto';
import { CreateQuoteRequestDto } from '@/modules/wholesale/dto/create-quote-request.dto';
import { QuoteRequest } from '@/modules/wholesale/entities/quote-request.entity';
import { Quotation } from '@/modules/wholesale/entities/quotation.entity';
import { WholesaleOrder } from '@/modules/wholesale/entities/wholesale-order.entity';
import { QuoteRequestStatus } from '@/modules/wholesale/enums/quote-request-status.enum';
import { QuotationStatus } from '@/modules/wholesale/enums/quotation-status.enum';
import { WholesaleOrdersService } from '@/modules/wholesale/wholesale-orders.service';

@Injectable()
export class WholesaleQuotesService {
  constructor(
    @InjectRepository(QuoteRequest)
    private readonly requestsRepository: Repository<QuoteRequest>,
    @InjectRepository(Quotation)
    private readonly quotationsRepository: Repository<Quotation>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    private readonly pricingService: PricingService,
    private readonly vendorsService: VendorsService,
    private readonly ordersService: WholesaleOrdersService,
    private readonly dataSource: DataSource,
  ) {}

  async createRequest(buyerUserId: string, dto: CreateQuoteRequestDto): Promise<QuoteRequest> {
    // Same visibility rule as the wholesale cart: a pending, rejected or deactivated product must
    // not open an RFQ, or the owning vendor would be asked to quote on something not on sale.
    const variant = await this.variantsRepository.findOne({
      where: { id: dto.productVariantId },
      relations: { product: { vendor: true } },
    });
    if (
      !variant ||
      !variant.isActive ||
      !variant.isWholesaleEligible ||
      !isProductPurchasable(variant.product)
    ) {
      throw new NotFoundException('Wholesale-eligible variant not found');
    }

    return this.requestsRepository.save(
      this.requestsRepository.create({
        buyerUserId,
        productVariantId: dto.productVariantId,
        requestedQuantity: dto.requestedQuantity,
        message: dto.message ?? null,
      }),
    );
  }

  async listMine(buyerUserId: string): Promise<QuoteRequest[]> {
    return this.requestsRepository.find({
      where: { buyerUserId },
      order: { createdAt: 'DESC' },
    });
  }

  /** Incoming RFQs for a vendor's own wholesale-eligible variants (or every request, for admin). */
  async listIncoming(actor: AuthenticatedUser): Promise<QuoteRequest[]> {
    if (actor.role === UserRole.SUPER_ADMIN) {
      return this.requestsRepository
        .createQueryBuilder('rfq')
        .leftJoinAndSelect('rfq.productVariant', 'variant')
        .leftJoinAndSelect('variant.product', 'product')
        .orderBy('rfq.createdAt', 'DESC')
        .getMany();
    }

    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(actor.id);
    const ownProducts = await this.productsRepository.find({ where: { vendorId } });
    if (ownProducts.length === 0) {
      return [];
    }
    const ownVariants = await this.variantsRepository.find({
      where: { productId: In(ownProducts.map((p) => p.id)) },
    });
    if (ownVariants.length === 0) {
      return [];
    }

    return this.requestsRepository
      .createQueryBuilder('rfq')
      .leftJoinAndSelect('rfq.productVariant', 'variant')
      .leftJoinAndSelect('variant.product', 'product')
      .where('rfq.productVariantId IN (:...ids)', { ids: ownVariants.map((v) => v.id) })
      .orderBy('rfq.createdAt', 'DESC')
      .getMany();
  }

  /**
   * An RFQ is visible to its buyer, to an admin, and to the vendor that owns its variant. Anyone else
   * (other buyers, other vendors) is refused, so negotiated prices and buyer details stay private.
   */
  private async assertCanViewRequest(
    request: QuoteRequest,
    actor: AuthenticatedUser,
  ): Promise<void> {
    if (actor.role === UserRole.SUPER_ADMIN || request.buyerUserId === actor.id) {
      return;
    }
    await this.pricingService.assertCanManageVariant(request.productVariantId, actor);
  }

  /** Quotations already issued against a request (newest first). Only for the request's owner or admin/vendor. */
  async listQuotationsForRequest(
    requestId: string,
    actor: AuthenticatedUser,
  ): Promise<Quotation[]> {
    const request = await this.findRequestOrFail(requestId);
    await this.assertCanViewRequest(request, actor);
    return this.quotationsRepository.find({
      where: { quoteRequestId: requestId },
      order: { createdAt: 'DESC' },
    });
  }

  /** One RFQ, visible only to its buyer, an admin, or the vendor that owns its variant. */
  async findRequestForActor(id: string, actor: AuthenticatedUser): Promise<QuoteRequest> {
    const request = await this.findRequestOrFail(id);
    await this.assertCanViewRequest(request, actor);
    return request;
  }

  async findRequestOrFail(id: string): Promise<QuoteRequest> {
    const request = await this.requestsRepository.findOne({ where: { id } });
    if (!request) {
      throw new NotFoundException('Quote request not found');
    }
    return request;
  }

  async createQuotation(
    requestId: string,
    dto: CreateQuotationDto,
    actor: AuthenticatedUser,
  ): Promise<Quotation> {
    const request = await this.findRequestOrFail(requestId);
    if (request.status !== QuoteRequestStatus.OPEN) {
      throw new BadRequestException('This request has already been quoted or closed');
    }
    await this.pricingService.assertCanManageVariant(request.productVariantId, actor);

    const quotation = await this.quotationsRepository.save(
      this.quotationsRepository.create({
        quoteRequestId: requestId,
        issuedByUserId: actor.id,
        pricePerUnit: dto.pricePerUnit,
        quantity: dto.quantity ?? request.requestedQuantity,
        validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
        notes: dto.notes ?? null,
      }),
    );

    await this.requestsRepository.update(requestId, { status: QuoteRequestStatus.QUOTED });
    return quotation;
  }

  async findQuotationOrFail(id: string): Promise<Quotation> {
    const quotation = await this.quotationsRepository.findOne({ where: { id } });
    if (!quotation) {
      throw new NotFoundException('Quotation not found');
    }
    return quotation;
  }

  /** One quotation, visible to the issuing vendor and to whoever may see its RFQ (buyer, owning vendor, admin). */
  async findQuotationForActor(id: string, actor: AuthenticatedUser): Promise<Quotation> {
    const quotation = await this.findQuotationOrFail(id);
    if (quotation.issuedByUserId === actor.id) {
      return quotation;
    }
    const request = await this.findRequestOrFail(quotation.quoteRequestId);
    await this.assertCanViewRequest(request, actor);
    return quotation;
  }

  async accept(
    quotationId: string,
    buyerUserId: string,
    shippingAddress: ShippingAddressDto,
    paymentMethod: PaymentMethod,
  ): Promise<WholesaleOrder> {
    const quotation = await this.assertBuyerOwnsQuotation(quotationId, buyerUserId);
    await this.assertQuotationIsActionable(quotation);

    const request = await this.findRequestOrFail(quotation.quoteRequestId);
    // The claim (PENDING -> ACCEPTED) and the order commit in one transaction, and the claim is
    // conditional, so two concurrent accepts cannot both create an order from the same quotation.
    const orderId = await this.dataSource.transaction(async (em) => {
      const claimed = await em
        .getRepository(Quotation)
        .update(
          { id: quotationId, status: QuotationStatus.PENDING },
          { status: QuotationStatus.ACCEPTED },
        );
      if (!claimed.affected) {
        throw new BadRequestException('This quotation is no longer pending');
      }

      const order = await this.ordersService.createFromQuotation(
        em,
        buyerUserId,
        request.productVariantId,
        quotation.quantity,
        quotation.pricePerUnit,
        shippingAddress,
        paymentMethod,
      );

      await em
        .getRepository(QuoteRequest)
        .update(request.id, { status: QuoteRequestStatus.CLOSED });
      return order.id;
    });

    return this.ordersService.findOrFail(orderId);
  }

  async reject(quotationId: string, buyerUserId: string): Promise<Quotation> {
    const quotation = await this.assertBuyerOwnsQuotation(quotationId, buyerUserId);
    await this.assertQuotationIsActionable(quotation);

    // Conditional on PENDING, so a reject cannot land after a concurrent accept.
    const claimed = await this.quotationsRepository.update(
      { id: quotationId, status: QuotationStatus.PENDING },
      { status: QuotationStatus.REJECTED },
    );
    if (!claimed.affected) {
      throw new BadRequestException('This quotation is no longer pending');
    }
    await this.requestsRepository.update(quotation.quoteRequestId, {
      status: QuoteRequestStatus.CLOSED,
    });

    return this.findQuotationOrFail(quotationId);
  }

  private async assertBuyerOwnsQuotation(
    quotationId: string,
    buyerUserId: string,
  ): Promise<Quotation> {
    const quotation = await this.findQuotationOrFail(quotationId);
    const request = await this.findRequestOrFail(quotation.quoteRequestId);
    if (request.buyerUserId !== buyerUserId) {
      throw new ForbiddenException('This quotation was not issued for your request');
    }
    return quotation;
  }

  private async assertQuotationIsActionable(quotation: Quotation): Promise<void> {
    if (quotation.status !== QuotationStatus.PENDING) {
      throw new BadRequestException('This quotation is no longer pending');
    }
    if (quotation.validUntil && quotation.validUntil.getTime() < Date.now()) {
      // Lazily transition to EXPIRED on first touch past validUntil, mirroring
      // the stock-reservation expiry pattern from Phase 3.
      await this.quotationsRepository.update(quotation.id, { status: QuotationStatus.EXPIRED });
      throw new BadRequestException('This quotation has expired');
    }
  }
}
