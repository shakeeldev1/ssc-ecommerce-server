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
import { Partner } from '@/modules/partners/entities/partner.entity';
import { PartnerBranch } from '@/modules/partners/entities/partner-branch.entity';
import { PartnerOfferDiscountType } from '@/modules/partners/enums/partner-offer-discount-type.enum';
import { PartnerOfferStatus } from '@/modules/partners/enums/partner-offer-status.enum';
import { decimalTransformer } from '@/modules/partners/entities/decimal.transformer';

/** A discount a partner offers students. A partner can have several, each with dates and limits. */
@Entity('partner_offers')
@Index('IDX_partner_offers_partner_id', ['partnerId'])
export class PartnerOffer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'partner_id' })
  partnerId: string;

  @ManyToOne(() => Partner, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'partner_id', foreignKeyConstraintName: 'FK_partner_offers_partner_id' })
  partner: Partner;

  /** Null means the offer applies at every branch. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => PartnerBranch, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_partner_offers_branch_id' })
  branch: PartnerBranch | null;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 16, name: 'discount_type' })
  discountType: PartnerOfferDiscountType;

  /** Percent (0 to 100) for percent offers, currency units for fixed offers. */
  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  value: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'max_discount_amount',
    nullable: true,
    transformer: decimalTransformer,
  })
  maxDiscountAmount: number | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'min_bill_amount',
    default: 0,
    transformer: decimalTransformer,
  })
  minBillAmount: number;

  @Column({ type: 'timestamptz', name: 'valid_from', nullable: true })
  validFrom: Date | null;

  @Column({ type: 'timestamptz', name: 'valid_to', nullable: true })
  validTo: Date | null;

  @Column({ type: 'integer', default: 0 })
  priority: number;

  @Column({ type: 'varchar', length: 16, default: PartnerOfferStatus.ACTIVE })
  status: PartnerOfferStatus;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
