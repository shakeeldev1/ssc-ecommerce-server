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
import { ProductChangeRequestStatus } from '@/modules/catalog/enums/product-change-request-status.enum';
import type { ProductChanges } from '@/modules/catalog/utils/product-change-request.util';

/** An admin's proposed changes to a vendor product, waiting for the vendor's decision. */
@Entity('product_change_requests')
@Index('IDX_product_change_requests_product_id', ['productId'])
// At most one pending request per product: the database enforces it even under concurrent requests.
@Index('UQ_product_change_requests_one_pending', ['productId'], {
  unique: true,
  where: `"status" = 'pending'`,
})
export class ProductChangeRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'product_id',
    foreignKeyConstraintName: 'FK_product_change_requests_product',
  })
  product: Product;

  /** The admin who asked for the change. Null if that account was removed later. */
  @Column({ type: 'uuid', name: 'requested_by_user_id', nullable: true })
  requestedByUserId: string | null;

  @Column({ type: 'varchar', length: 16, default: ProductChangeRequestStatus.PENDING })
  status: ProductChangeRequestStatus;

  @Column({ type: 'jsonb', name: 'proposed_changes' })
  proposedChanges: ProductChanges;

  /** Why the admin is asking for the change. Shown to the vendor. */
  @Column({ type: 'text', name: 'admin_message', nullable: true })
  adminMessage: string | null;

  /** The vendor's reason when they reject the request. */
  @Column({ type: 'text', name: 'vendor_response', nullable: true })
  vendorResponse: string | null;

  @Column({ type: 'uuid', name: 'resolved_by_user_id', nullable: true })
  resolvedByUserId: string | null;

  @Column({ type: 'timestamp with time zone', name: 'resolved_at', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
