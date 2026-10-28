import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';

/** One row per approval-state change of a product, so reviews and reapprovals leave a trail. */
@Entity('product_approval_history')
export class ProductApprovalHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product: Product;

  /** Null for the first recorded state of a product. */
  @Column({ type: 'varchar', length: 32, name: 'from_status', nullable: true })
  fromStatus: ProductApprovalStatus | null;

  @Column({ type: 'varchar', length: 32, name: 'to_status' })
  toStatus: ProductApprovalStatus;

  /** Null when the system made the change (e.g. automatic reapproval). */
  @Column({ type: 'uuid', name: 'actor_user_id', nullable: true })
  actorUserId: string | null;

  /** Admin's rejection or change request, the vendor's feedback target, or the system's reason. */
  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
