import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Order } from '@/modules/orders/entities/order.entity';
import { OrderItemFulfillmentStatus } from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

@Entity('order_items')
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  @ManyToOne(() => Order, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Order;

  @Index()
  @Column({ type: 'uuid', name: 'product_variant_id' })
  productVariantId: string;

  /**
   * The vendor who owns this line, snapshotted at checkout. Null for platform-owned products.
   * Vendor queries and fulfillment use this, so later catalogue changes cannot move a line to
   * another vendor.
   */
  @Index()
  @Column({ type: 'uuid', name: 'vendor_id', nullable: true })
  vendorId: string | null;

  /**
   * The vendor branch whose stock this line was taken from and which ships it. Null for store-owned
   * lines. Snapshotted at checkout, like vendorId.
   */
  @Index('IDX_order_items_branch_id')
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => VendorBranch, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_order_items_branch' })
  branch: VendorBranch | null;

  /** Snapshots below freeze the product as it was at purchase time, independent of later catalog edits. */
  @Column({ type: 'varchar', length: 255, name: 'product_name' })
  productName: string;

  @Column({ type: 'varchar', length: 64, name: 'sku' })
  sku: string;

  @Column({ type: 'jsonb', name: 'variant_attributes', default: {} })
  variantAttributes: Record<string, string>;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'unit_price',
    transformer: decimalTransformer,
  })
  unitPrice: number;

  @Column({ type: 'int' })
  quantity: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'line_total',
    transformer: decimalTransformer,
  })
  lineTotal: number;

  /** What the customer paid for this line: its share of the order total (discounts and tax included). Refunds use it. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'paid_amount',
    nullable: true,
    transformer: decimalTransformer,
  })
  paidAmount: number | null;

  /** Listed price of the line (unit price x quantity) before any discount: the commission base. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'listed_amount',
    nullable: true,
    transformer: decimalTransformer,
  })
  listedAmount: number | null;

  /** Card-holder discount the vendor funded on this line (section 16.1). */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'vendor_card_discount_amount',
    default: 0,
    transformer: decimalTransformer,
  })
  vendorCardDiscountAmount: number;

  /** Total commission on this line (all shares together). */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'commission_amount',
    default: 0,
    transformer: decimalTransformer,
  })
  commissionAmount: number;

  /** What the vendor receives for this line: listed - vendor card discount - commission. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'vendor_payable_amount',
    nullable: true,
    transformer: decimalTransformer,
  })
  vendorPayableAmount: number | null;

  @Column({ type: 'uuid', name: 'commission_agreement_id', nullable: true })
  commissionAgreementId: string | null;

  @Column({ type: 'int', name: 'commission_agreement_version', nullable: true })
  commissionAgreementVersion: number | null;

  /** Where this line's vendor payable is: unpaid, requested in a payout, paid, or reversed (cancelled or returned). */
  @Column({ type: 'varchar', length: 16, name: 'payout_status', default: 'unpaid' })
  payoutStatus: 'unpaid' | 'requested' | 'paid' | 'reversed';

  @Column({ type: 'uuid', name: 'payout_request_id', nullable: true })
  payoutRequestId: string | null;

  /** The owning vendor's fulfillment progress for this line (pending → packed → shipped). */
  @Column({
    type: 'enum',
    enum: OrderItemFulfillmentStatus,
    name: 'fulfillment_status',
    default: OrderItemFulfillmentStatus.PENDING,
  })
  fulfillmentStatus: OrderItemFulfillmentStatus;

  /** When the owning vendor accepted this line (cash-on-delivery orders wait for acceptance). Null until then. */
  @Column({ type: 'timestamptz', name: 'vendor_accepted_at', nullable: true })
  vendorAcceptedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
