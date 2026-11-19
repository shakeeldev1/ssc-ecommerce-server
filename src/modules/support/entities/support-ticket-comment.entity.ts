import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '@/modules/users/entities/user.entity';
import { SupportTicket } from '@/modules/support/entities/support-ticket.entity';

/** A reply on a ticket. Internal notes are visible to staff only. */
@Entity('support_ticket_comments')
export class SupportTicketComment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_support_ticket_comments_ticket_id', ['ticketId'])
  @Column({ type: 'uuid', name: 'ticket_id' })
  ticketId: string;

  @ManyToOne(() => SupportTicket, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ticket_id' })
  ticket: SupportTicket;

  @Column({ type: 'uuid', name: 'author_user_id', nullable: true })
  authorUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'author_user_id', foreignKeyConstraintName: 'FK_support_ticket_comments_author' })
  author: User | null;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'boolean', name: 'is_internal', default: false })
  isInternal: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
