import { describe, expect, it } from 'vitest';
import { CartService } from '@/modules/cart/cart.service';

const line = (price: number, quantity: number) => ({
  quantity,
  productVariant: { price },
});

describe('CartService.getSummary', () => {
  it('sums line totals to currency scale without float drift', async () => {
    // 0.1 * 3 + 0.2 is 0.5000000000000001 in floating point; the cart must show 0.5.
    const service = new CartService(
      { find: () => Promise.resolve([line(0.1, 3), line(0.2, 1)]) } as never,
      {} as never,
    );

    const summary = await service.getSummary('user-1');

    expect(summary.subtotal).toBe(0.5);
    expect(summary.totalItems).toBe(4);
  });

  it('returns a zero subtotal for an empty cart', async () => {
    const service = new CartService({ find: () => Promise.resolve([]) } as never, {} as never);

    const summary = await service.getSummary('user-1');

    expect(summary.subtotal).toBe(0);
  });
});
