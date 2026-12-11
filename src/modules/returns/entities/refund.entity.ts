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
import { CommissionChannel } from '@/modules/commission/enums/commission-channel.enum';
import { ReturnRequest } from '@/modules/returns/entities/return-request.entity';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

export enum RefundStatus {
  REQUESTED = 'requested',
  APPROVED = 'approved',
  PAID = 'paid',
  REJECTED = 'rejected',
}

export enum RefundSource {
  /** An approved return of one order line. */
  RETURN = 'return',
  /** The order was cancelled after it was paid. */
  CANCELLATION = 'cancellation',
}

/**
 * One refund per order line that was paid for and is being given back. Money is paid by manual bank
 * transfer (M2): the admin records the transfer reference and optional proof when marking it paid.
 * Two approvals are needed above the threshold (M4); see MoneyApproval.
 */
@Entity('refunds')
export class Refund {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Null for refunds created by a cancellation (there is no return request). */
  @Index()
  @Column({ type: 'uuid', name: 'return_request_id', nullable: true })
  returnRequestId: string | null;

  @ManyToOne(() => ReturnRequest, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'return_request_id' })
  returnRequest: ReturnRequest | null;

  @Column({ type: 'enum', enum: CommissionChannel, name: 'order_channel' })
  orderChannel: CommissionChannel;

  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  /** The order line this refund belongs to (order_items or wholesale_order_items, per orderChannel). */
  @Column({ type: 'uuid', name: 'order_item_id', nullable: true })
  orderItemId: string | null;

  @Column({ type: 'varchar', length: 24, default: RefundSource.RETURN })
  source: RefundSource;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({ type: 'text' })
  reason: string;

  @Index()
  @Column({ type: 'varchar', length: 16, default: RefundStatus.REQUESTED })
  status: RefundStatus;

  @Column({ type: 'varchar', length: 24, default: 'bank_transfer' })
  method: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  reference: string | null;

  @Column({ type: 'varchar', length: 500, name: 'proof_url', nullable: true })
  proofUrl: string | null;

  @Column({ type: 'uuid', name: 'decided_by', nullable: true })
  decidedBy: string | null;

  @Column({ type: 'timestamptz', name: 'decided_at', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'uuid', name: 'paid_by', nullable: true })
  paidBy: string | null;

  @Column({ type: 'timestamptz', name: 'paid_at', nullable: true })
  paidAt: Date | null;

  @Column({ type: 'text', name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
