import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { CartItem } from '@/modules/cart/entities/cart-item.entity';
import { CartSummary } from '@/modules/cart/interfaces/cart-summary.interface';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { roundMoney } from '@/common/utils/money.util';
import { isProductPurchasable } from '@/modules/catalog/utils/purchasability.util';

// Images are needed for the cart thumbnails; without them the client crashes on `product.images`.
const CART_ITEM_RELATIONS = { productVariant: { product: { images: true } } };

@Injectable()
export class CartService {
  constructor(
    @InjectRepository(CartItem)
    private readonly cartItemsRepository: Repository<CartItem>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
  ) {}

  /** Locks this user's cart rows for the rest of the surrounding transaction (used by checkout). */
  async lockCart(userId: string, manager: EntityManager): Promise<void> {
    await manager.getRepository(CartItem).find({
      where: { userId },
      select: { id: true },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async getSummary(userId: string, manager?: EntityManager): Promise<CartSummary> {
    const cartItems = manager ? manager.getRepository(CartItem) : this.cartItemsRepository;
    const items = await cartItems.find({
      where: { userId },
      relations: CART_ITEM_RELATIONS,
      order: { createdAt: 'ASC' },
    });

    // Rounded once at the end: summing float line totals first leaves drift such as 0.30000000000000004.
    const subtotal = roundMoney(
      items.reduce((sum, item) => sum + item.productVariant.price * item.quantity, 0),
    );
    const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

    return { items, subtotal, totalItems };
  }

  async addItem(userId: string, productVariantId: string, quantity: number): Promise<CartSummary> {
    const variant = await this.variantsRepository.findOne({
      where: { id: productVariantId },
      relations: { product: { vendor: true } },
    });
    if (!variant || !variant.isActive || !isProductPurchasable(variant.product)) {
      throw new NotFoundException('Product variant not found');
    }

    const existing = await this.cartItemsRepository.findOne({
      where: { userId, productVariantId },
    });

    if (existing) {
      // Relative increment: a read-then-write here would lose one of two concurrent adds of the same variant.
      await this.cartItemsRepository.increment({ id: existing.id }, 'quantity', quantity);
    } else {
      await this.cartItemsRepository.save(
        this.cartItemsRepository.create({ userId, productVariantId, quantity }),
      );
    }

    return this.getSummary(userId);
  }

  async updateItem(
    userId: string,
    productVariantId: string,
    quantity: number,
  ): Promise<CartSummary> {
    const existing = await this.findItemOrFail(userId, productVariantId);
    await this.cartItemsRepository.update(existing.id, { quantity });
    return this.getSummary(userId);
  }

  async removeItem(userId: string, productVariantId: string): Promise<CartSummary> {
    const existing = await this.findItemOrFail(userId, productVariantId);
    await this.cartItemsRepository.delete(existing.id);
    return this.getSummary(userId);
  }

  async clear(userId: string, manager?: EntityManager): Promise<void> {
    const cartItems = manager ? manager.getRepository(CartItem) : this.cartItemsRepository;
    await cartItems.delete({ userId });
  }

  private async findItemOrFail(userId: string, productVariantId: string): Promise<CartItem> {
    const existing = await this.cartItemsRepository.findOne({
      where: { userId, productVariantId },
    });
    if (!existing) {
      throw new BadRequestException('This item is not in your cart');
    }
    return existing;
  }
}
