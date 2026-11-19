import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Discount offers (campaigns) replace the single rate per holder type.
 *  - discount_campaigns: admin-run offers with dates, audience, caps and budgets.
 *  - discount_campaign_usages: one row per offer applied to an order.
 *  - orders.applied_offers: the offers used on each order, for the order record.
 * Each active standing discount is carried over as an offer for its holder type,
 * so nothing changes for holders on deploy. card_discount_settings is kept as history.
 */
export class DiscountCampaigns1790960000000 implements MigrationInterface {
  name = 'DiscountCampaigns1790960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "discount_campaigns" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(120) NOT NULL, "description" text, "discount_type" character varying(10) NOT NULL, "value" numeric(12,2) NOT NULL, "max_discount_per_order" numeric(12,2), "budget_total" numeric(14,2), "per_person_limit" integer, "starts_at" TIMESTAMP WITH TIME ZONE, "ends_at" TIMESTAMP WITH TIME ZONE, "status" character varying(10) NOT NULL DEFAULT 'active', "priority" integer NOT NULL DEFAULT 0, "audience" jsonb NOT NULL DEFAULT '{}', "product_scope" character varying(20) NOT NULL DEFAULT 'all_eligible', "category_id" uuid, "created_by_user_id" uuid, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_discount_campaigns_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_discount_campaigns_discount_type" ON "discount_campaigns" ("discount_type")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_discount_campaigns_status" ON "discount_campaigns" ("status")`,
    );

    await queryRunner.query(
      `CREATE TABLE "discount_campaign_usages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "campaign_id" uuid NOT NULL, "order_id" uuid NOT NULL, "user_id" uuid NOT NULL, "amount" numeric(12,2) NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_discount_campaign_usages_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_discount_campaign_usages_campaign_id" ON "discount_campaign_usages" ("campaign_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_discount_campaign_usages_order_id" ON "discount_campaign_usages" ("order_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_discount_campaign_usages_user_id" ON "discount_campaign_usages" ("user_id")`,
    );

    await queryRunner.query(`ALTER TABLE "orders" ADD "applied_offers" jsonb`);

    // Carry each active standing discount over as an offer for its holder type.
    await queryRunner.query(
      `INSERT INTO "discount_campaigns" ("name", "description", "discount_type", "value", "max_discount_per_order", "status", "priority", "audience")
       SELECT
         'Standing offer: ' || CASE holder_type::text WHEN 'student' THEN 'school students' WHEN 'individual' THEN 'individuals' ELSE 'employees' END,
         'Carried over from the standing card discount',
         CASE WHEN discount_type::text = 'fixed' THEN 'fixed' ELSE 'percent' END,
         CASE WHEN discount_type::text = 'fixed' THEN discount_amount ELSE discount_percent END,
         max_discount_per_order,
         'active',
         0,
         jsonb_build_object('holderTypes', jsonb_build_array(holder_type::text))
       FROM "card_discount_settings"
       WHERE is_active = true
         AND (CASE WHEN discount_type::text = 'fixed' THEN discount_amount ELSE discount_percent END) > 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "applied_offers"`);
    await queryRunner.query(`DROP TABLE "discount_campaign_usages"`);
    await queryRunner.query(`DROP TABLE "discount_campaigns"`);
  }
}
