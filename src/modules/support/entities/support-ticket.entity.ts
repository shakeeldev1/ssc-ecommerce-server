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
import {
  SupportCategory,
  SupportPriority,
  SupportStatus,
} from '@/modules/support/enums/support-enums';

/** A request for help from a student, parent, vendor, merchant or staff member, or a complaint. */
@Entity('support_tickets')
export class SupportTicket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('UQ_support_tickets_number', { unique: true })
  @Column({ type: 'varchar', length: 32, name: 'ticket_number' })
  ticketNumber: string;

  @Column({ type: 'uuid', name: 'requester_user_id', nullable: true })
  requesterUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'requester_user_id', foreignKeyConstraintName: 'FK_support_tickets_requester' })
  requester: User | null;

  @Column({ type: 'varchar', length: 40 })
  category: SupportCategory;

  @Column({ type: 'varchar', length: 16 })
  priority: SupportPriority;

  @Index('IDX_support_tickets_status', ['status'])
  @Column({ type: 'varchar', length: 24 })
  status: SupportStatus;

  @Column({ type: 'varchar', length: 160 })
  subject: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'uuid', name: 'assigned_to_user_id', nullable: true })
  assignedToUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_to_user_id', foreignKeyConstraintName: 'FK_support_tickets_assignee' })
  assignedTo: User | null;

  @Column({ type: 'timestamptz', name: 'resolved_at', nullable: true })
  resolvedAt: Date | null;

  /** Last reply or status change. Used to sort the queue so stale tickets surface. */
  @Column({ type: 'timestamptz', name: 'last_activity_at' })
  lastActivityAt: Date;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
