import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReturnRequest } from '@/modules/returns/entities/return-request.entity';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

/** One order line inside a return request. Filled in by the admin's approval (restock, refund). */
@Entity('return_request_items')
@Index('UQ_return_request_items_request_line', ['returnRequestId', 'orderItemId'], { unique: true })
export class ReturnRequestItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'return_request_id' })
  returnRequestId: string;

  @ManyToOne(() => ReturnRequest, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'return_request_id' })
  returnRequest: ReturnRequest;

  @Index()
  @Column({ type: 'uuid', name: 'order_item_id' })
  orderItemId: string;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'boolean', nullable: true })
  restock: boolean | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, name: 'refund_amount', nullable: true, transformer: decimalTransformer })
  refundAmount: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
