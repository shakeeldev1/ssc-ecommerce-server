import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { isProductPurchasable } from '@/modules/catalog/utils/purchasability.util';
import { PricingService } from '@/modules/pricing/pricing.service';
import { WholesaleCartItem } from '@/modules/wholesale/entities/wholesale-cart-item.entity';
import { WholesaleCartSummary } from '@/modules/wholesale/interfaces/wholesale-cart-summary.interface';

const CART_ITEM_RELATIONS = { productVariant: { product: true } };

@Injectable()
export class WholesaleCartService {
  constructor(
    @InjectRepository(WholesaleCartItem)
    private readonly cartItemsRepository: Repository<WholesaleCartItem>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    private readonly pricingService: PricingService,
  ) {}

  /** Locks this buyer's cart rows for the rest of the surrounding transaction (used by checkout). */
  async lockCart(buyerUserId: string, manager: EntityManager): Promise<void> {
    await manager.getRepository(WholesaleCartItem).find({
      where: { buyerUserId },
      select: { id: true },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async getSummary(buyerUserId: string, manager?: EntityManager): Promise<WholesaleCartSummary> {
    const cartItems = manager ? manager.getRepository(WholesaleCartItem) : this.cartItemsRepository;
    const items = await cartItems.find({
      where: { buyerUserId },
      relations: CART_ITEM_RELATIONS,
      order: { createdAt: 'ASC' },
    });

    const lines = await Promise.all(
      items.map(async (item) => {
        const unitPrice = await this.pricingService.resolveUnitPrice(
          item.productVariantId,
          buyerUserId,
          item.quantity,
        );
        return { item, unitPrice, lineTotal: unitPrice * item.quantity };
      }),
    );

    const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
    const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

    return { lines, subtotal, totalItems };
  }

  async addItem(
    buyerUserId: string,
    productVariantId: string,
    quantity: number,
  ): Promise<WholesaleCartSummary> {
    const variant = await this.variantsRepository.findOne({
      where: { id: productVariantId },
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

    const existing = await this.cartItemsRepository.findOne({
      where: { buyerUserId, productVariantId },
    });
    const newQuantity = (existing?.quantity ?? 0) + quantity;
    this.assertMeetsMoq(variant, newQuantity);

    if (existing) {
      // Relative increment, so a concurrent add to the same line is not overwritten by this one.
      await this.cartItemsRepository.increment({ id: existing.id }, 'quantity', quantity);
    } else {
      await this.cartItemsRepository.save(
        this.cartItemsRepository.create({ buyerUserId, productVariantId, quantity: newQuantity }),
      );
    }

    return this.getSummary(buyerUserId);
  }

  async updateItem(
    buyerUserId: string,
    productVariantId: string,
    quantity: number,
  ): Promise<WholesaleCartSummary> {
    const existing = await this.findItemOrFail(buyerUserId, productVariantId);
    const variant = await this.variantsRepository.findOne({ where: { id: productVariantId } });
    if (variant) {
      this.assertMeetsMoq(variant, quantity);
    }

    await this.cartItemsRepository.update(existing.id, { quantity });
    return this.getSummary(buyerUserId);
  }

  async removeItem(buyerUserId: string, productVariantId: string): Promise<WholesaleCartSummary> {
    const existing = await this.findItemOrFail(buyerUserId, productVariantId);
    await this.cartItemsRepository.delete(existing.id);
    return this.getSummary(buyerUserId);
  }

  async clear(buyerUserId: string, manager?: EntityManager): Promise<void> {
    const cartItems = manager ? manager.getRepository(WholesaleCartItem) : this.cartItemsRepository;
    await cartItems.delete({ buyerUserId });
  }

  private assertMeetsMoq(variant: ProductVariant, quantity: number): void {
    if (variant.wholesaleMoq !== null && quantity < variant.wholesaleMoq) {
      throw new BadRequestException(
        `This variant requires a minimum order quantity of ${variant.wholesaleMoq}`,
      );
    }
  }

  private async findItemOrFail(
    buyerUserId: string,
    productVariantId: string,
  ): Promise<WholesaleCartItem> {
    const existing = await this.cartItemsRepository.findOne({
      where: { buyerUserId, productVariantId },
    });
    if (!existing) {
      throw new BadRequestException('This item is not in your wholesale cart');
    }
    return existing;
  }
}
