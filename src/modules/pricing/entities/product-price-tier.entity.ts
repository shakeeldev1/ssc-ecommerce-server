import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

/**
 * A quantity price-break for every option of one product, e.g. "15+ items => 180.00 each". Set once
 * per product; a variant tier (PriceTier) overrides it for that one option.
 */
@Entity('product_price_tiers')
@Index(['productId', 'minQuantity'], { unique: true })
export class ProductPriceTier {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @Column({ type: 'int', name: 'min_quantity' })
  minQuantity: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'price_per_unit',
    transformer: decimalTransformer,
  })
  pricePerUnit: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
