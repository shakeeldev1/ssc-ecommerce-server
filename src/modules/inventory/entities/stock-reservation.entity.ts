import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ReservationStatus } from '@/modules/inventory/enums/reservation-status.enum';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';

/** A temporary stock hold (e.g. an item sitting in a cart) that auto-expires if not consumed. */
@Entity('stock_reservations')
export class StockReservation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'product_variant_id' })
  productVariantId: string;

  @ManyToOne(() => ProductVariant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_variant_id' })
  productVariant: ProductVariant;

  /** The branch whose stock is held. Null for store-owned variants. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => VendorBranch, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_stock_reservations_branch' })
  branch: VendorBranch | null;

  @Column({ type: 'int' })
  quantity: number;

  @Index()
  @Column({ type: 'enum', enum: ReservationStatus, default: ReservationStatus.ACTIVE })
  status: ReservationStatus;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', name: 'released_at', nullable: true })
  releasedAt: Date | null;

  @Column({ type: 'timestamptz', name: 'consumed_at', nullable: true })
  consumedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
