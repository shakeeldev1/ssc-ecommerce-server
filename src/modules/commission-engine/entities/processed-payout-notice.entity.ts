import { CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** Event ids of paid notices already applied, so a repeated notice changes nothing (replay protection). */
@Entity('processed_commission_payout_notices')
export class ProcessedPayoutNotice {
  @PrimaryColumn({ type: 'uuid', name: 'event_id' })
  eventId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'received_at' })
  receivedAt: Date;
}
