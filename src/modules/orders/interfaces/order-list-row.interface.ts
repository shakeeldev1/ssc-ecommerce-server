import { Order } from '@/modules/orders/entities/order.entity';

/** An order in the super admin list, with how many of its lines are store-owned and how many belong to vendors. */
export type OrderListRow = Order & {
  storeLineCount: number;
  vendorLineCount: number;
};
