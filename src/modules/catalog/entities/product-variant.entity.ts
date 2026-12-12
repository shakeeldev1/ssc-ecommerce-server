import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Product } from '@/modules/catalog/entities/product.entity';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import type { VariantStockSummary } from '@/modules/inventory/interfaces/variant-stock-summary.interface';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

@Entity('product_variants')
export class ProductVariant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product: Product;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64 })
  sku: string;

  /** e.g. { "color": "Red", "size": "M" } */
  @Column({ type: 'jsonb', default: {} })
  attributes: Record<string, string>;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  price: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'compare_at_price',
    nullable: true,
    transformer: decimalTransformer,
  })
  compareAtPrice: number | null;

  /** True when the vendor set this option's price on purpose; otherwise it follows the product price. */
  @Column({ type: 'boolean', name: 'price_is_override', default: false })
  priceIsOverride: boolean;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  /** Optional photo for this variant. When null, the product gallery is shown instead. */
  @Column({ type: 'varchar', length: 2048, name: 'image_url', nullable: true })
  imageUrl: string | null;

  /** Cloudinary id, kept only so the image can be replaced or deleted; never sent to shoppers. */
  @Column({ type: 'varchar', length: 255, name: 'image_public_id', nullable: true, select: false })
  imagePublicId: string | null;

  /** Whether wholesale buyers can RFQ/bulk-order this variant at all. */
  @Index()
  @Column({ type: 'boolean', name: 'is_wholesale_eligible', default: false })
  isWholesaleEligible: boolean;

  /** Minimum quantity for a wholesale line on this variant; null = no minimum. */
  @Column({ type: 'int', name: 'wholesale_moq', nullable: true })
  wholesaleMoq: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /** Stock rows: one for a store-owned variant, one per holding branch for a vendor variant. */
  @OneToMany(() => Inventory, (inventory) => inventory.productVariant)
  inventories: Inventory[];

  /**
   * Stock across every place that can sell this variant. Computed from `inventories` when a
   * response is built; it is not a column.
   */
  inventory?: VariantStockSummary | null;
}
