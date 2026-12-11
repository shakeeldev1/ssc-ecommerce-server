import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { WholesaleOrder } from '@/modules/wholesale/entities/wholesale-order.entity';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

@Entity('wholesale_order_items')
export class WholesaleOrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  @ManyToOne(() => WholesaleOrder, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: WholesaleOrder;

  @Index()
  @Column({ type: 'uuid', name: 'product_variant_id' })
  productVariantId: string;

  /** The branch that holds and ships this line. Null for store-owned products. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => VendorBranch, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_wholesale_order_items_branch' })
  branch: VendorBranch | null;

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

  /** What the buyer paid for this line: its share of the order total. Refunds use it. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'paid_amount',
    nullable: true,
    transformer: decimalTransformer,
  })
  paidAmount: number | null;

  /** The vendor who owns this line's product (snapshotted at checkout). Null for platform-owned lines. */
  @Index('IDX_wholesale_order_items_vendor_id')
  @Column({ type: 'uuid', name: 'vendor_id', nullable: true })
  vendorId: string | null;

  /** Listed price of the line (its pre-tax line total): the commission base (M5, same as retail). */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'listed_amount',
    nullable: true,
    transformer: decimalTransformer,
  })
  listedAmount: number | null;

  /** Wholesale has no card-holder discount, so this is always 0. Kept for the same vendor payable formula as retail. */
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

  /** What the vendor receives for this line: listed - commission. */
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

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
