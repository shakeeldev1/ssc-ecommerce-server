import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PaymentFrequency } from '@/modules/partners/enums/payment-frequency.enum';
import { PartnerStatus } from '@/modules/partners/enums/partner-status.enum';
import { PartnerType } from '@/modules/partners/enums/partner-type.enum';
import { decimalTransformer } from '@/modules/partners/entities/decimal.transformer';

/**
 * A shop, mall or restaurant that gives discounts to cardholders and pays commission to the
 * platform. The owner and any managers are linked through partner_members.
 */
@Entity('partners')
@Index('IDX_partners_status', ['status'])
@Index('IDX_partners_district_tehsil', ['district', 'tehsil'])
export class Partner {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, name: 'business_name' })
  businessName: string;

  @Column({ type: 'enum', enum: PartnerType, name: 'business_type' })
  businessType: PartnerType;

  @Column({ type: 'varchar', length: 64, name: 'registration_number', nullable: true })
  registrationNumber: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 80 })
  province: string;

  @Column({ type: 'varchar', length: 120 })
  region: string;

  @Column({ type: 'varchar', length: 120 })
  district: string;

  @Column({ type: 'varchar', length: 120 })
  tehsil: string;

  @Column({ type: 'varchar', length: 160 })
  place: string;

  @Column({ type: 'varchar', length: 300, name: 'address_line' })
  addressLine: string;

  /** Shown on the public directory. */
  @Column({ type: 'varchar', length: 32, name: 'public_phone' })
  publicPhone: string;

  /** Shown on the public directory. */
  @Column({ type: 'varchar', length: 255, name: 'public_email' })
  publicEmail: string;

  @Column({ type: 'varchar', length: 255, name: 'owner_full_name' })
  ownerFullName: string;

  /** 13-digit CNIC. Never returned to a partner; admins see it masked. */
  @Column({ type: 'varchar', length: 13, name: 'owner_cnic' })
  ownerCnic: string;

  @Column({ type: 'varchar', length: 32, name: 'owner_mobile' })
  ownerMobile: string;

  /** Set by an admin. Must be above 0 before the partner can be approved. */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'discount_percent',
    default: 0,
    transformer: decimalTransformer,
  })
  discountPercent: number;

  /** Optional cap on a single discount. Null means no cap. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'max_discount_amount',
    nullable: true,
    transformer: decimalTransformer,
  })
  maxDiscountAmount: number | null;

  /** Platform commission, as a percent of the gross bill. Never shown on public endpoints. */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'commission_percent',
    default: 0,
    transformer: decimalTransformer,
  })
  commissionPercent: number;

  @Column({
    type: 'enum',
    enum: PaymentFrequency,
    name: 'payment_frequency',
    default: PaymentFrequency.MANUAL,
  })
  paymentFrequency: PaymentFrequency;

  @Column({ type: 'enum', enum: PartnerStatus, default: PartnerStatus.PENDING })
  status: PartnerStatus;

  @Column({ type: 'text', name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;

  @Column({ type: 'timestamptz', name: 'approved_at', nullable: true })
  approvedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
