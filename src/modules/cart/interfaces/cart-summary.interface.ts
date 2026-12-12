import { CartItem } from '@/modules/cart/entities/cart-item.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';

/** A cart line as the shopper sees it: stock summary, and whether checkout would accept it now. */
export interface CartLineView extends Omit<CartItem, 'productVariant'> {
  productVariant: Omit<ProductVariant, 'inventories'>;
  isPurchasable: boolean;
  /** Price per item after quantity tiers: the figure checkout charges. */
  unitPrice: number;
  /** The option's own price before any quantity tier. Shown with the saving when different. */
  listPrice: number;
}

export interface CartSummary {
  items: CartLineView[];
  subtotal: number;
  totalItems: number;
}
