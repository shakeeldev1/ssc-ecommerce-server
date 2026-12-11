import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { decimalTransformer } from './decimal.transformer';

export type PayableAdjustmentStatus = 'pending' | 'applied' | 'final';

/**
 * A reversal of a vendor payable that was already requested or paid (design section 7 and Phase 5):
 * a negative amount that nets against the vendor's next payout. Pending until it is applied to a request.
 */
@Entity('vendor_payable_adjustments')
export class VendorPayableAdjustment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'vendor_id' })
  vendorId: string;

  /** The retail line this adjustment reverses. Exactly one of this and wholesaleOrderItemId is set. */
  @Index()
  @Column({ type: 'uuid', name: 'order_item_id', nullable: true })
  orderItemId: string | null;

  /** The wholesale line this adjustment reverses (M5). Exactly one of this and orderItemId is set. */
  @Index('IDX_vendor_payable_adjustments_wholesale_item')
  @Column({ type: 'uuid', name: 'wholesale_order_item_id', nullable: true })
  wholesaleOrderItemId: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  @Column({ type: 'varchar', length: 16 })
  status: PayableAdjustmentStatus;

  @Column({ type: 'uuid', name: 'payout_request_id', nullable: true })
  payoutRequestId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
