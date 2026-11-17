import { CouponType } from '@/modules/coupons/enums/coupon-type.enum';
import { toCouponPreview } from '@/modules/coupons/utils/to-coupon-preview.util';

describe('toCouponPreview', () => {
  it('keeps the code, type, value and discount, and drops usage and eligibility internals', () => {
    const preview = toCouponPreview({
      discountAmount: 150,
      coupon: {
        id: 'c-1',
        code: 'SAVE150',
        type: CouponType.FIXED,
        value: 150,
        usageCount: 42,
        usageLimit: 100,
        perUserLimit: 1,
        studentOnly: true,
        minOrderAmount: 1000,
        maxDiscountAmount: null,
        startsAt: null,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
        isActive: true,
      } as never,
    });

    expect(preview).toEqual({
      coupon: { id: 'c-1', code: 'SAVE150', type: CouponType.FIXED, value: 150 },
      discountAmount: 150,
    });
  });
});
