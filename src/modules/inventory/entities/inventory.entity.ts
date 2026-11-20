import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';

/**
 * Stock of one variant at one place. A store-owned variant has one row with no branch. A vendor
 * variant has one row per branch that holds it. Each branch's stock is counted on its own.
 */
@Entity('inventories')
@Index('UQ_inventories_store_variant', ['productVariantId'], {
  unique: true,
  where: '"branch_id" IS NULL',
})
@Index('UQ_inventories_branch_variant', ['productVariantId', 'branchId'], {
  unique: true,
  where: '"branch_id" IS NOT NULL',
})
export class Inventory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'product_variant_id' })
  productVariantId: string;

  @ManyToOne(() => ProductVariant, (variant) => variant.inventories, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'product_variant_id',
    foreignKeyConstraintName: 'FK_4f0621d2ad06f42e4ceda1b4d01',
  })
  productVariant: ProductVariant;

  /** The vendor branch that holds this stock. Null for store-owned products. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => VendorBranch, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_inventories_branch' })
  branch: VendorBranch | null;

  @Column({ type: 'int', name: 'available_quantity', default: 0 })
  availableQuantity: number;

  @Column({ type: 'int', name: 'reserved_quantity', default: 0 })
  reservedQuantity: number;

  @Column({ type: 'int', name: 'damaged_quantity', default: 0 })
  damagedQuantity: number;

  /** Lifetime counters for reporting  not "currently held" stock. */
  @Column({ type: 'int', name: 'total_sold_quantity', default: 0 })
  totalSoldQuantity: number;

  @Column({ type: 'int', name: 'total_returned_quantity', default: 0 })
  totalReturnedQuantity: number;

  @Column({ type: 'int', name: 'low_stock_threshold', default: 5 })
  lowStockThreshold: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
