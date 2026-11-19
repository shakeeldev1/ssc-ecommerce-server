import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Audit trail for card statuses SSC changed because the card system said so,
 * either from a pushed event or from the daily reconciliation. Admins review
 * these to see what changed and why.
 */
@Entity('card_status_corrections')
export class CardStatusCorrection {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'card_number', type: 'varchar', length: 32 })
  cardNumber: string;

  @Column({ name: 'old_status', type: 'varchar', length: 20 })
  oldStatus: string;

  @Column({ name: 'new_status', type: 'varchar', length: 20 })
  newStatus: string;

  /** 'event' for a pushed status event, 'reconciliation' for the daily check. */
  @Column({ type: 'varchar', length: 24 })
  source: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
