import { CouponEvaluation } from '@/modules/coupons/interfaces/coupon-evaluation.interface';
import { CouponPreview } from '@/modules/coupons/interfaces/coupon-preview.interface';

export const toCouponPreview = (evaluation: CouponEvaluation): CouponPreview => ({
  coupon: {
    id: evaluation.coupon.id,
    code: evaluation.coupon.code,
    type: evaluation.coupon.type,
    value: evaluation.coupon.value,
  },
  discountAmount: evaluation.discountAmount,
});
