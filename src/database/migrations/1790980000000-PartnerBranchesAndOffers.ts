import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partner branches and offers.
 *  - partner_branches: a partner's outlets.
 *  - partner_offers: discounts a partner offers students (percent or fixed, with dates, minimum bill
 *    and cap). Each partner's existing flat discount becomes one "Standard discount" offer, so nothing
 *    changes for current partners on deploy.
 *  - partner_transactions: branch, offer used (snapshot), idempotency key and cancellation fields.
 *  - partner_members: optional branch assignment.
 */
export class PartnerBranchesAndOffers1790980000000 implements MigrationInterface {
  name = 'PartnerBranchesAndOffers1790980000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "partner_branches" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "partner_id" uuid NOT NULL, "name" character varying(160) NOT NULL, "district" character varying(120) NOT NULL, "tehsil" character varying(120), "address_line" character varying(300) NOT NULL, "phone" character varying(32), "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_partner_branches_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_branches_partner_id" ON "partner_branches" ("partner_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_branches" ADD CONSTRAINT "FK_partner_branches_partner_id" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "partner_offers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "partner_id" uuid NOT NULL, "branch_id" uuid, "name" character varying(120) NOT NULL, "discount_type" character varying(16) NOT NULL, "value" numeric(12,2) NOT NULL, "max_discount_amount" numeric(12,2), "min_bill_amount" numeric(12,2) NOT NULL DEFAULT 0, "valid_from" TIMESTAMP WITH TIME ZONE, "valid_to" TIMESTAMP WITH TIME ZONE, "priority" integer NOT NULL DEFAULT 0, "status" character varying(16) NOT NULL DEFAULT 'active', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_partner_offers_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_offers_partner_id" ON "partner_offers" ("partner_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_offers" ADD CONSTRAINT "FK_partner_offers_partner_id" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_offers" ADD CONSTRAINT "FK_partner_offers_branch_id" FOREIGN KEY ("branch_id") REFERENCES "partner_branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Move each partner's current flat discount into one standard offer.
    await queryRunner.query(
      `INSERT INTO "partner_offers" ("partner_id", "name", "discount_type", "value", "max_discount_amount", "min_bill_amount", "priority", "status") SELECT "id", 'Standard discount', 'percent', "discount_percent", "max_discount_amount", 0, 0, 'active' FROM "partners" WHERE "discount_percent" > 0`,
    );

    await queryRunner.query(`ALTER TYPE "public"."partner_transactions_status_enum" ADD VALUE IF NOT EXISTS 'cancelled'`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "branch_id" uuid`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "offer_id" uuid`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "offer_name_snapshot" character varying(120)`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "discount_type_snapshot" character varying(16)`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "idempotency_key" character varying(64)`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "cancelled_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "cancelled_by_user_id" uuid`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" ADD "cancel_reason" text`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_partner_transactions_partner_idempotency" ON "partner_transactions" ("partner_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_branch_id" FOREIGN KEY ("branch_id") REFERENCES "partner_branches"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_offer_id" FOREIGN KEY ("offer_id") REFERENCES "partner_offers"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`ALTER TABLE "partner_members" ADD "branch_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "partner_members" ADD CONSTRAINT "FK_partner_members_branch_id" FOREIGN KEY ("branch_id") REFERENCES "partner_branches"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "partner_members" DROP CONSTRAINT "FK_partner_members_branch_id"`);
    await queryRunner.query(`ALTER TABLE "partner_members" DROP COLUMN "branch_id"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_offer_id"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_branch_id"`);
    await queryRunner.query(`DROP INDEX "UQ_partner_transactions_partner_idempotency"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "cancel_reason"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "cancelled_by_user_id"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "cancelled_at"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "idempotency_key"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "discount_type_snapshot"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "offer_name_snapshot"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "offer_id"`);
    await queryRunner.query(`ALTER TABLE "partner_transactions" DROP COLUMN "branch_id"`);
    // PostgreSQL cannot remove a value from an enum, so 'cancelled' stays in the type on rollback.
    await queryRunner.query(`DROP TABLE "partner_offers"`);
    await queryRunner.query(`DROP TABLE "partner_branches"`);
  }
}
