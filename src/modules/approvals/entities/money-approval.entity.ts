import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

export type MoneyApprovalEntityType = 'refund' | 'settlement' | 'payout';

/** Two-person approval for a money movement (docs/money-safety-plan.md section 3). */
@Entity('money_approvals')
@Index('UQ_money_approvals_entity', ['entityType', 'entityId'], { unique: true })
export class MoneyApproval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 24, name: 'entity_type' })
  entityType: MoneyApprovalEntityType;

  @Column({ type: 'uuid', name: 'entity_id' })
  entityId: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({ type: 'boolean', name: 'requires_second', default: false })
  requiresSecond: boolean;

  /** Null for refunds that existed before approvals were introduced: no requester restriction. */
  @Column({ type: 'uuid', name: 'requested_by', nullable: true })
  requestedBy: string | null;

  @Column({ type: 'uuid', name: 'first_approved_by', nullable: true })
  firstApprovedBy: string | null;

  @Column({ type: 'timestamptz', name: 'first_approved_at', nullable: true })
  firstApprovedAt: Date | null;

  @Column({ type: 'uuid', name: 'second_approved_by', nullable: true })
  secondApprovedBy: string | null;

  @Column({ type: 'timestamptz', name: 'second_approved_at', nullable: true })
  secondApprovedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
