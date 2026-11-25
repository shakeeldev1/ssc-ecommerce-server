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

  @Index({ unique: true })
  @Column({ type: 'uuid', name: 'order_item_id' })
  orderItemId: string;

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
