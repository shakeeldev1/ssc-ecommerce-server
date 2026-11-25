import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { CommissionValueType, SplitBeneficiaryType } from '../enums/commission.enums';
import { decimalTransformer } from './decimal.transformer';
import { CommissionAgreement } from './commission-agreement.entity';

/**
 * One beneficiary share of an agreement. The platform is never stored: it is the remainder
 * of the total after the shares (commission design, section 5.1).
 */
@Entity('commission_agreement_splits')
export class CommissionAgreementSplit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'agreement_id' })
  agreementId: string;

  @ManyToOne(() => CommissionAgreement, (agreement) => agreement.splits, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agreement_id', foreignKeyConstraintName: 'FK_commission_agreement_splits_agreement' })
  agreement: CommissionAgreement;

  @Column({ type: 'varchar', length: 16, name: 'beneficiary_type' })
  beneficiaryType: SplitBeneficiaryType;

  /** Null means "the buyer's resolved school or franchise at sale time". */
  @Column({ type: 'varchar', length: 64, name: 'beneficiary_id', nullable: true })
  beneficiaryId: string | null;

  @Column({ type: 'varchar', length: 16, name: 'value_type' })
  valueType: CommissionValueType;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 4,
    transformer: decimalTransformer,
  })
  value: number;
}
