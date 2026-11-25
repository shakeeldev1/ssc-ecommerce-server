import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { User } from '@/modules/users/entities/user.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import { PartnerSettlement } from '@/modules/partners/entities/partner-settlement.entity';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import { decimalTransformer } from '@/modules/partners/entities/decimal.transformer';
import { PartnerBranch } from '@/modules/partners/entities/partner-branch.entity';
import { PartnerOffer } from '@/modules/partners/entities/partner-offer.entity';

/**
 * One sale at a partner. The terms in force at the time are copied onto the row (the
 * *_snapshot columns), so later changes to a partner's terms never rewrite history.
 */
@Entity('partner_transactions')
// One sale per idempotency key at a partner, so a retried confirm cannot record twice.
@Index('UQ_partner_transactions_partner_idempotency', ['partnerId', 'idempotencyKey'], {
  unique: true,
  where: '"idempotency_key" IS NOT NULL',
})
@Index('IDX_partner_transactions_partner_id', ['partnerId'])
@Index('IDX_partner_transactions_status', ['status'])
@Index('IDX_partner_transactions_created_at', ['createdAt'])
@Index('IDX_partner_transactions_card_number', ['cardNumber'])
@Index('IDX_partner_transactions_customer_user_id', ['customerUserId'])
@Index('IDX_partner_transactions_settlement_id', ['settlementId'])
export class PartnerTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('UQ_partner_transactions_invoice_number', { unique: true })
  @Column({ type: 'varchar', length: 32, name: 'invoice_number' })
  invoiceNumber: string;

  @Column({ type: 'uuid', name: 'partner_id' })
  partnerId: string;

  @ManyToOne(() => Partner, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'partner_id',
    foreignKeyConstraintName: 'FK_partner_transactions_partner_id',
  })
  partner: Partner;

  @Column({ type: 'uuid', name: 'smart_card_id', nullable: true })
  smartCardId: string | null;

  @ManyToOne(() => SmartCard, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'smart_card_id',
    foreignKeyConstraintName: 'FK_partner_transactions_smart_card_id',
  })
  smartCard: SmartCard | null;

  /** Copied from the card at sale time, so the record survives card changes. */
  @Column({ type: 'varchar', length: 64, name: 'card_number' })
  cardNumber: string;

  @Column({ type: 'uuid', name: 'customer_user_id', nullable: true })
  customerUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'customer_user_id',
    foreignKeyConstraintName: 'FK_partner_transactions_customer_user_id',
  })
  customer: User | null;

  @Column({ type: 'uuid', name: 'recorded_by_user_id', nullable: true })
  recordedByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'recorded_by_user_id',
    foreignKeyConstraintName: 'FK_partner_transactions_recorded_by_user_id',
  })
  recordedBy: User | null;

  @Column({
    type: 'enum',
    enum: PartnerTransactionStatus,
    default: PartnerTransactionStatus.COMPLETED,
  })
  status: PartnerTransactionStatus;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'bill_amount',
    transformer: decimalTransformer,
  })
  billAmount: number;

  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'discount_percent_snapshot',
    transformer: decimalTransformer,
  })
  discountPercentSnapshot: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'max_discount_amount_snapshot',
    nullable: true,
    transformer: decimalTransformer,
  })
  maxDiscountAmountSnapshot: number | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'discount_amount',
    transformer: decimalTransformer,
  })
  discountAmount: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'net_amount',
    transformer: decimalTransformer,
  })
  netAmount: number;

  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'commission_percent_snapshot',
    transformer: decimalTransformer,
  })
  commissionPercentSnapshot: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'commission_amount',
    transformer: decimalTransformer,
  })
  commissionAmount: number;

  /** The agreement and version this sale was priced under (commission design, section 5.1). */
  @Column({ type: 'uuid', name: 'commission_agreement_id', nullable: true })
  commissionAgreementId: string | null;

  @Column({ type: 'int', name: 'commission_agreement_version', nullable: true })
  commissionAgreementVersion: number | null;

  /** Null while the commission is unsettled. Set when it is folded into a settlement. */
  @Column({ type: 'uuid', name: 'settlement_id', nullable: true })
  settlementId: string | null;

  @ManyToOne(() => PartnerSettlement, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'settlement_id',
    foreignKeyConstraintName: 'FK_partner_transactions_settlement_id',
  })
  settlement: PartnerSettlement | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  /** Branch the sale was made at. Null for sales recorded before branches existed. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => PartnerBranch, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_partner_transactions_branch_id' })
  branch: PartnerBranch | null;

  /** The offer applied. Null for sales recorded before offers existed. */
  @Column({ type: 'uuid', name: 'offer_id', nullable: true })
  offerId: string | null;

  @ManyToOne(() => PartnerOffer, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'offer_id', foreignKeyConstraintName: 'FK_partner_transactions_offer_id' })
  offer: PartnerOffer | null;

  /** Copied from the offer at the time of sale, so later edits never rewrite history. */
  @Column({ type: 'varchar', length: 120, name: 'offer_name_snapshot', nullable: true })
  offerNameSnapshot: string | null;

  @Column({ type: 'varchar', length: 16, name: 'discount_type_snapshot', nullable: true })
  discountTypeSnapshot: string | null;

  /** Set by the client on confirm. A repeat with the same key returns the original sale. */
  @Column({ type: 'varchar', length: 64, name: 'idempotency_key', nullable: true })
  idempotencyKey: string | null;

  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', name: 'cancelled_by_user_id', nullable: true })
  cancelledByUserId: string | null;

  @Column({ type: 'text', name: 'cancel_reason', nullable: true })
  cancelReason: string | null;
}
