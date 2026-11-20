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

  /** The owning vendor's fulfillment progress for this line (pending → packed → shipped). */
  @Column({
    type: 'enum',
    enum: OrderItemFulfillmentStatus,
    name: 'fulfillment_status',
    default: OrderItemFulfillmentStatus.PENDING,
  })
  fulfillmentStatus: OrderItemFulfillmentStatus;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
