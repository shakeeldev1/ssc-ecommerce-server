import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * One row per card status event already applied. A repeated delivery of the
 * same event ID is recognised here and does nothing.
 */
@Entity('processed_card_events')
export class ProcessedCardEvent {
  @PrimaryColumn({ name: 'event_id', type: 'varchar', length: 64 })
  eventId: string;

  @Column({ name: 'event_type', type: 'varchar', length: 40 })
  eventType: string;

  @Column({ name: 'card_number', type: 'varchar', length: 32 })
  cardNumber: string;

  @CreateDateColumn({ name: 'received_at', type: 'timestamptz' })
  receivedAt: Date;
}
