import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { CartItem } from '@/modules/cart/entities/cart-item.entity';
import {
  CartLineView,
  CartSummary,
} from '@/modules/cart/interfaces/cart-summary.interface';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { roundMoney } from '@/common/utils/money.util';
import { isProductPurchasable } from '@/modules/catalog/utils/purchasability.util';
import { isPlaceActive } from '@/modules/inventory/inventory.service';
import { summariseStockRows } from '@/modules/inventory/utils/stock-allocation.util';

// Images are needed for the cart thumbnails; without them the client crashes on `product.images`.
// Stock rows and the vendor are loaded only to compute each line's stock and purchasability, then dropped.
const CART_ITEM_RELATIONS = {
  productVariant: { product: { images: true, vendor: true }, inventories: { branch: true } },
};

const toCartLine = (item: CartItem): CartLineView => {
  const { inventories, ...variant } = item.productVariant;
  const sellable = (inventories ?? []).filter((row) => isPlaceActive(row.branch));
  const product = item.productVariant.product;
  const isPurchasable = Boolean(
    item.productVariant.isActive && product && isProductPurchasable(product),
  );
  return {
    ...item,
    productVariant: {
      ...variant,
      inventory: summariseStockRows(sellable),
      // The vendor record is internal; the shopper only needs the product.
      product: product ? { ...product, vendor: null } : product,
    },
    isPurchasable,
  };
};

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
    const rows = await cartItems.find({
      where: { userId },
      relations: CART_ITEM_RELATIONS,
      order: { createdAt: 'ASC' },
    });
    const items = rows.map(toCartLine);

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
      relations: { product: { vendor: true }, inventories: { branch: true } },
    });
    if (!variant || !variant.isActive || !isProductPurchasable(variant.product)) {
      throw new NotFoundException('Product variant not found');
    }

    const existing = await this.cartItemsRepository.findOne({
      where: { userId, productVariantId },
    });

    // Same rule checkout uses: only active places count, and the cart line total must fit in stock.
    const sellable = (variant.inventories ?? []).filter((row) => isPlaceActive(row.branch));
    const available = summariseStockRows(sellable)?.availableQuantity ?? 0;
    const inCart = existing?.quantity ?? 0;
    if (inCart + quantity > available) {
      const name = variant.product?.name ?? variant.sku;
      const options = Object.values(variant.attributes ?? {}).join(' / ');
      const label = options ? `${name} (${options})` : name;
      const left = Math.max(available - inCart, 0);
      let message: string;
      if (available === 0) {
        message = `${label} is out of stock.`;
      } else if (left === 0) {
        message = `${label} is already at its maximum in your cart. Only ${available} available.`;
      } else {
        message = `Only ${left} more of ${label} can be added. ${available} available in total.`;
      }
      throw new BadRequestException(message);
    }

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
