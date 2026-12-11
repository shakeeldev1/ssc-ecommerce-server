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

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
