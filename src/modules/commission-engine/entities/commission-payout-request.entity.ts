import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { decimalTransformer } from './decimal.transformer';

export type PayoutRequestStatus = 'requested' | 'approved' | 'paid' | 'rejected';

/** A payout asked for by a beneficiary (design 5.3 and 16.6). Vendors are the only beneficiary in SSC. */
@Entity('commission_payout_requests')
export class CommissionPayoutRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 16, name: 'beneficiary_type' })
  beneficiaryType: 'vendor';

  @Column({ type: 'varchar', length: 64, name: 'beneficiary_id' })
  beneficiaryId: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  @Column({ type: 'varchar', length: 16 })
  status: PayoutRequestStatus;

  @Column({ type: 'uuid', name: 'requested_by' })
  requestedBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'requested_at' })
  requestedAt: Date;

  @Column({ type: 'uuid', name: 'decided_by', nullable: true })
  decidedBy: string | null;

  @Column({ type: 'timestamptz', name: 'decided_at', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  reference: string | null;

  @Column({ type: 'varchar', length: 500, name: 'proof_url', nullable: true })
  proofUrl: string | null;

  @Column({ type: 'varchar', length: 500, name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;

  @Column({ type: 'timestamptz', name: 'paid_at', nullable: true })
  paidAt: Date | null;
}
