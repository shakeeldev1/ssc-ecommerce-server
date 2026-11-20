import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { Order } from '@/modules/orders/entities/order.entity';

/** A branch as a vendor order shows it: its id and name. */
export interface BranchRef {
  id: string;
  name: string;
}

/** One of the vendor's own lines, with the branch that holds and ships it. */
export interface VendorOrderLine extends Omit<OrderItem, 'order' | 'branch'> {
  branch: BranchRef | null;
}

/**
 * An order as a single vendor sees it: only their own line items, plus the
 * shipping details they need to fulfill and their own portion of the total.
 * Other vendors' items and the whole-order money are never exposed.
 */
export interface VendorOrderView {
  id: string;
  orderNumber: string;
  status: Order['status'];
  paymentStatus: Order['paymentStatus'];
  shippingAddress: Order['shippingAddress'];
  createdAt: Date;
  /** The vendor's lines in this order, limited to the requested branch when one was asked for. */
  items: VendorOrderLine[];
  /** The branches those lines come from, so the order shows where it ships from. */
  branches: BranchRef[];
  vendorItemCount: number;
  vendorSubtotal: number;
}

/** The full vendor view of one order: adds payment, invoice and the status history. */
export interface VendorOrderDetail extends VendorOrderView {
  invoiceNumber: string;
  paymentMethod: Order['paymentMethod'];
  statusHistory: { status: Order['status']; note: string | null; createdAt: Date }[];
}
