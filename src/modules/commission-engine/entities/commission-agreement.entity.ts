import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { CommissionSubjectType, CommissionValueType } from '../enums/commission.enums';
import { decimalTransformer } from './decimal.transformer';
import { CommissionAgreementSplit } from './commission-agreement-split.entity';

/**
 * One version of the commission a partner or vendor owes. Edits never change a row:
 * a new version closes the open one (validTo) and starts the next. Sales keep the
 * agreement id and version they were made under (commission design, section 5.1).
 */
@Entity('commission_agreements')
export class CommissionAgreement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 16, name: 'subject_type' })
  subjectType: CommissionSubjectType;

  @Column({ type: 'uuid', name: 'subject_id' })
  subjectId: string;

  @Column({ type: 'varchar', length: 16, name: 'total_type' })
  totalType: CommissionValueType;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 4,
    name: 'total_value',
    transformer: decimalTransformer,
  })
  totalValue: number;

  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'timestamptz', name: 'valid_from' })
  validFrom: Date;

  /** Null while this is the current version. */
  @Column({ type: 'timestamptz', name: 'valid_to', nullable: true })
  validTo: Date | null;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @OneToMany(() => CommissionAgreementSplit, (split) => split.agreement)
  splits: CommissionAgreementSplit[];
}
