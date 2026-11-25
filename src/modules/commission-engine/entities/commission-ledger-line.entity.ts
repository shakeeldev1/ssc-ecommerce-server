import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type {
  CommissionLedgerStatus,
  CommissionSubjectType,
  CommissionValueType,
  LineBeneficiaryType,
} from '../enums/commission.enums';
import { decimalTransformer } from './decimal.transformer';
import { CommissionAgreement } from './commission-agreement.entity';

/**
 * One append-only commission entry (commission design, section 5.2). Amounts are never
 * updated in place: a cancellation or re-attribution writes a reversal line and new lines.
 * Only `status` changes over time (accrued -> payable -> requested -> paid, or reversed).
 */
@Entity('commission_ledger_lines')
export class CommissionLedgerLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 'partner_transaction' for now; 'order_item' is added in Phase 3. */
  @Index('IDX_commission_ledger_lines_source')
  @Column({ type: 'varchar', length: 32, name: 'source_type' })
  sourceType: string;

  @Column({ type: 'uuid', name: 'source_id' })
  sourceId: string;

  @Column({ type: 'varchar', length: 16, name: 'subject_type', nullable: true })
  subjectType: CommissionSubjectType | null;

  @Column({ type: 'uuid', name: 'subject_id', nullable: true })
  subjectId: string | null;

  @Column({ type: 'varchar', length: 16, name: 'beneficiary_type' })
  beneficiaryType: LineBeneficiaryType;

  @Column({ type: 'varchar', length: 64, name: 'beneficiary_id', nullable: true })
  beneficiaryId: string | null;

  @Column({ type: 'uuid', name: 'agreement_id', nullable: true })
  agreementId: string | null;

  @ManyToOne(() => CommissionAgreement, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'agreement_id', foreignKeyConstraintName: 'FK_commission_ledger_lines_agreement' })
  agreement: CommissionAgreement | null;

  @Column({ type: 'int', name: 'agreement_version', nullable: true })
  agreementVersion: number | null;

  @Column({ type: 'varchar', length: 16, name: 'rate_type', nullable: true })
  rateType: CommissionValueType | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 4,
    name: 'rate_value',
    nullable: true,
    transformer: decimalTransformer,
  })
  rateValue: number | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'base_amount',
    transformer: decimalTransformer,
  })
  baseAmount: number;

  /** Signed: negative for reversal lines. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  @Column({ type: 'uuid', name: 'reversal_of_id', nullable: true })
  reversalOfId: string | null;

  @Column({ type: 'varchar', length: 16, default: 'accrued' })
  status: CommissionLedgerStatus;

  @Column({ type: 'varchar', length: 160, name: 'idempotency_key', unique: true })
  idempotencyKey: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
