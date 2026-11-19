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
import { User } from '@/modules/users/entities/user.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import { PartnerSettlementStatus } from '@/modules/partners/enums/partner-settlement-status.enum';
import { decimalTransformer } from '@/modules/partners/entities/decimal.transformer';

/**
 * A payment request: the platform asks a partner to pay the unsettled commission for a period.
 * Its transactions are linked through partner_transactions.settlement_id.
 */
@Entity('partner_settlements')
@Index('IDX_partner_settlements_partner_id', ['partnerId'])
@Index('IDX_partner_settlements_status', ['status'])
@Index('IDX_partner_settlements_due_date', ['dueDate'])
export class PartnerSettlement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'partner_id' })
  partnerId: string;

  @ManyToOne(() => Partner, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'partner_id', foreignKeyConstraintName: 'FK_partner_settlements_partner_id' })
  partner: Partner;

  @Column({
    type: 'enum',
    enum: PartnerSettlementStatus,
    default: PartnerSettlementStatus.REQUESTED,
  })
  status: PartnerSettlementStatus;

  /** PKT calendar dates, YYYY-MM-DD. */
  @Column({ type: 'date', name: 'period_start' })
  periodStart: string;

  @Column({ type: 'date', name: 'period_end' })
  periodEnd: string;

  @Column({ type: 'date', name: 'due_date' })
  dueDate: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({ type: 'integer', name: 'transaction_count' })
  transactionCount: number;

  @Column({ type: 'varchar', length: 512, name: 'payment_proof_url', nullable: true })
  paymentProofUrl: string | null;

  @Column({ type: 'varchar', length: 255, name: 'payment_proof_public_id', nullable: true })
  paymentProofPublicId: string | null;

  @Column({ type: 'timestamptz', name: 'submitted_at', nullable: true })
  submittedAt: Date | null;

  @Column({ type: 'timestamptz', name: 'received_at', nullable: true })
  receivedAt: Date | null;

  @Column({ type: 'uuid', name: 'received_by_user_id', nullable: true })
  receivedByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'received_by_user_id',
    foreignKeyConstraintName: 'FK_partner_settlements_received_by_user_id',
  })
  receivedBy: User | null;

  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', name: 'created_by_user_id', nullable: true })
  createdByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'created_by_user_id',
    foreignKeyConstraintName: 'FK_partner_settlements_created_by_user_id',
  })
  createdBy: User | null;

  /** Partner's note with the proof, or the admin's note when the payment is confirmed. */
  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
