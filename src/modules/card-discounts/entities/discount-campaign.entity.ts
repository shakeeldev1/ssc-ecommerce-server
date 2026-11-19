import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { CardDiscountType } from '@/modules/card-discounts/enums/card-discount-type.enum';
import { DiscountCampaignStatus } from '@/modules/card-discounts/enums/discount-campaign-status.enum';

const decimalTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) =>
    value === undefined || value === null ? value : parseFloat(value),
};

/**
 * Who an offer applies to. Within one field the values are alternatives (any
 * match counts); across fields every non-empty field must match. An empty or
 * missing field means "any".
 */
export interface DiscountCampaignAudience {
  holderTypes?: ExternalHolderType[];
  provinces?: string[];
  districts?: string[];
  cities?: string[];
  schools?: string[];
  /** Card-system holder IDs, for named students or individuals. */
  holderIds?: string[];
}

/**
 * An admin-run discount offer: a percentage or fixed amount, for a set audience,
 * over a set period, with optional caps. Replaces the old single rate per holder
 * type; a standing offer is just a campaign with no dates and no narrowing.
 */
@Entity('discount_campaigns')
export class DiscountCampaign {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Index()
  @Column({ name: 'discount_type', type: 'varchar', length: 10 })
  discountType: CardDiscountType;

  /** Percentage (0–100) when discountType is percent; PKR amount when fixed. */
  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  value: number;

  /** Cap on this offer's total discount in one order (PKR); null = no cap. */
  @Column({
    name: 'max_discount_per_order',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  maxDiscountPerOrder: number | null;

  /** Total PKR this offer may give away across all orders; null = no budget. */
  @Column({
    name: 'budget_total',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  budgetTotal: number | null;

  /** Most orders one holder may use this offer on; null = no limit. */
  @Column({ name: 'per_person_limit', type: 'int', nullable: true })
  perPersonLimit: number | null;

  @Column({ name: 'starts_at', type: 'timestamptz', nullable: true })
  startsAt: Date | null;

  @Column({ name: 'ends_at', type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  @Index()
  @Column({ type: 'varchar', length: 10, default: DiscountCampaignStatus.ACTIVE })
  status: DiscountCampaignStatus;

  /** Ties between equally good offers go to the higher priority. */
  @Column({ type: 'int', default: 0 })
  priority: number;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  audience: DiscountCampaignAudience;

  /** 'all_eligible' = every card-discount-eligible product; 'category' = one category only. */
  @Column({ name: 'product_scope', type: 'varchar', length: 20, default: 'all_eligible' })
  productScope: 'all_eligible' | 'category';

  @Column({ name: 'category_id', type: 'uuid', nullable: true })
  categoryId: string | null;

  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
