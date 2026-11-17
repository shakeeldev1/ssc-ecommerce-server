import { ProductReview } from '@/modules/reviews/entities/product-review.entity';

/** A review as shown to anyone browsing the storefront: no reviewer or order ids. */
export type PublicProductReview = Omit<ProductReview, 'userId' | 'orderId' | 'product'>;

/** Lists the fields explicitly so a field added to the entity later does not leak by default. */
export const toPublicReview = (review: ProductReview): PublicProductReview => ({
  id: review.id,
  productId: review.productId,
  rating: review.rating,
  comment: review.comment,
  status: review.status,
  createdAt: review.createdAt,
  updatedAt: review.updatedAt,
});
