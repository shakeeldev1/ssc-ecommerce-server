import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

const decimalTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) =>
    value === undefined || value === null ? value : parseFloat(value),
};

/**
 * One row per offer applied to an order. Used to enforce budgets and per-person
 * limits, and to show what each offer gave away.
 */
@Entity('discount_campaign_usages')
export class DiscountCampaignUsage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'campaign_id', type: 'uuid' })
  campaignId: string;

  @Index()
  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @Index()
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  amount: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
