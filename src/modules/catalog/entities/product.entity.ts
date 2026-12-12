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
import { Brand } from '@/modules/catalog/entities/brand.entity';
import { Category } from '@/modules/catalog/entities/category.entity';
import { ProductImage } from '@/modules/catalog/entities/product-image.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 280 })
  slug: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  /** Free-form key/value spec sheet (e.g. { "Material": "Cotton", "Weight": "200g" }). */
  @Column({ type: 'jsonb', nullable: true })
  specifications: Record<string, string> | null;

  @Index()
  @Column({ type: 'uuid', name: 'category_id' })
  categoryId: string;

  @ManyToOne(() => Category, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_id' })
  category: Category;

  @Index()
  @Column({ type: 'uuid', name: 'brand_id', nullable: true })
  brandId: string | null;

  @ManyToOne(() => Brand, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'brand_id' })
  brand: Brand | null;

  /** Null means an admin/platform-owned product; set means it belongs to that vendor's own catalogue. */
  @Index()
  @Column({ type: 'uuid', name: 'vendor_id', nullable: true })
  vendorId: string | null;

  @ManyToOne(() => Vendor, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'vendor_id' })
  vendor: Vendor | null;

  /** Whether this product is browsable in the student-discount storefront section. */
  @Index()
  @Column({ type: 'boolean', name: 'is_student_discount_eligible', default: false })
  isStudentDiscountEligible: boolean;

  /**
   * Card-holder discount the vendor funds on this product (0 to 100), or null for none.
   * Applies only to vendor products, only when a card is used (commission design, section 16.1).
   */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'vendor_card_discount_percent',
    nullable: true,
    transformer: {
      to: (value?: number | null) => value,
      from: (value?: string | null) => (value === null || value === undefined ? null : parseFloat(value)),
    },
  })
  vendorCardDiscountPercent: number | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  /**
   * Admin moderation gate. Vendor-created products start PENDING and only
   * appear on the storefront once an admin APPROVES them; admin/platform
   * products are created already APPROVED.
   */
  @Index()
  @Column({
    type: 'enum',
    enum: ProductApprovalStatus,
    name: 'approval_status',
    default: ProductApprovalStatus.PENDING,
  })
  approvalStatus: ProductApprovalStatus;

  @Column({ type: 'text', name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;

  /** Cheapest active variant price. Kept in step with variant writes so storefront price sorts run in SQL. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'min_price',
    nullable: true,
    transformer: {
      to: (value?: number | null) => value,
      from: (value?: string | null) => (value == null ? null : parseFloat(value)),
    },
  })
  minPrice: number | null;

  /** The price the vendor enters once. Options without their own price follow it. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'base_price',
    nullable: true,
    transformer: {
      to: (value?: number | null) => value,
      from: (value?: string | null) => (value == null ? null : parseFloat(value)),
    },
  })
  basePrice: number | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'base_compare_at_price',
    nullable: true,
    transformer: {
      to: (value?: number | null) => value,
      from: (value?: string | null) => (value == null ? null : parseFloat(value)),
    },
  })
  baseCompareAtPrice: number | null;

  @OneToMany(() => ProductVariant, (variant) => variant.product)
  variants: ProductVariant[];

  @OneToMany(() => ProductImage, (image) => image.product)
  images: ProductImage[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
