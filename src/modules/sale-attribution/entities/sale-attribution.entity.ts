import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** The sale being attributed: a partner transaction, or an e-commerce order. */
export type SaleSourceType = 'partner_transaction' | 'order';

/**
 * resolved: the card system returned the holder's profile; beneficiary ids are stored.
 * unresolved: the card system does not serve the card (not found, suspended, not activated).
 * pending: the card system could not be reached; retried until the first payout cycle.
 */
export type AttributionStatus = 'resolved' | 'unresolved' | 'pending';

/** Who the buyer is for one sale, taken from the card system at the time of sale. */
@Entity('sale_attributions')
@Index('UQ_sale_attributions_source', ['sourceType', 'sourceId'], { unique: true })
export class SaleAttribution {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 32, name: 'source_type' })
  sourceType: SaleSourceType;

  @Column({ type: 'uuid', name: 'source_id' })
  sourceId: string;

  @Column({ type: 'varchar', length: 64, name: 'holder_id', nullable: true })
  holderId: string | null;

  @Column({ type: 'varchar', length: 16, name: 'holder_type', nullable: true })
  holderType: string | null;

  /** Card-system institution id (school). */
  @Column({ type: 'varchar', length: 64, name: 'school_id', nullable: true })
  schoolId: string | null;

  @Column({ type: 'varchar', length: 255, name: 'school_name', nullable: true })
  schoolName: string | null;

  /** Card-system franchise id (district). */
  @Column({ type: 'varchar', length: 64, name: 'franchise_id', nullable: true })
  franchiseId: string | null;

  @Column({ type: 'varchar', length: 16 })
  status: AttributionStatus;

  @Column({ type: 'timestamptz', name: 'profile_resolved_at', nullable: true })
  profileResolvedAt: Date | null;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'varchar', length: 500, name: 'last_error', nullable: true })
  lastError: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
