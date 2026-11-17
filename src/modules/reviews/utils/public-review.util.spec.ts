import { describe, expect, it } from 'vitest';
import { ReviewStatus } from '@/modules/reviews/enums/review-status.enum';
import { ProductReview } from '@/modules/reviews/entities/product-review.entity';
import { toPublicReview } from '@/modules/reviews/utils/public-review.util';

describe('toPublicReview', () => {
  it('removes the reviewer and order ids but keeps the review content', () => {
    const review = Object.assign(new ProductReview(), {
      id: 'r-1',
      productId: 'p-1',
      userId: 'user-secret',
      orderId: 'order-secret',
      rating: 5,
      comment: 'Great pens',
      status: ReviewStatus.APPROVED,
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
      updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    });

    const shown = toPublicReview(review);

    expect(shown).toEqual({
      id: 'r-1',
      productId: 'p-1',
      rating: 5,
      comment: 'Great pens',
      status: ReviewStatus.APPROVED,
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
      updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    });
    expect(JSON.stringify(shown)).not.toContain('user-secret');
    expect(JSON.stringify(shown)).not.toContain('order-secret');
  });
});
