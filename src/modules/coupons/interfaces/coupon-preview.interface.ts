import { CouponType } from '@/modules/coupons/enums/coupon-type.enum';

/**
 * What a shopper may see when previewing a coupon. Usage counters, limits, validity windows and
 * eligibility rules stay on the server.
 */
export interface CouponPreview {
  coupon: { id: string; code: string; type: CouponType; value: number };
  discountAmount: number;
}
