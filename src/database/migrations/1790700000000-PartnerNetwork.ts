import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the partner role and the partner network: partner businesses (shops, malls, restaurants),
 * their team members, sales made against smart cards, and settlements that collect the platform's
 * commission. Money columns are numeric(12,2); percentages are numeric(5,2).
 */
export class PartnerNetwork1790700000000 implements MigrationInterface {
  name = 'PartnerNetwork1790700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."users_role_enum" ADD VALUE IF NOT EXISTS 'partner'`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."partners_business_type_enum" AS ENUM('restaurant', 'mall', 'store', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."partners_payment_frequency_enum" AS ENUM('weekly', 'monthly', 'manual')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."partners_status_enum" AS ENUM('pending', 'approved', 'rejected', 'suspended')`,
    );
    await queryRunner.query(
      `CREATE TABLE "partners" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "business_name" character varying(255) NOT NULL, "business_type" "public"."partners_business_type_enum" NOT NULL, "registration_number" character varying(64), "description" text, "province" character varying(80) NOT NULL, "region" character varying(120) NOT NULL, "district" character varying(120) NOT NULL, "tehsil" character varying(120) NOT NULL, "place" character varying(160) NOT NULL, "address_line" character varying(300) NOT NULL, "public_phone" character varying(32) NOT NULL, "public_email" character varying(255) NOT NULL, "owner_full_name" character varying(255) NOT NULL, "owner_cnic" character varying(13) NOT NULL, "owner_mobile" character varying(32) NOT NULL, "discount_percent" numeric(5,2) NOT NULL DEFAULT '0', "max_discount_amount" numeric(12,2), "commission_percent" numeric(5,2) NOT NULL DEFAULT '0', "payment_frequency" "public"."partners_payment_frequency_enum" NOT NULL DEFAULT 'manual', "status" "public"."partners_status_enum" NOT NULL DEFAULT 'pending', "rejection_reason" text, "approved_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_partners_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_partners_status" ON "partners" ("status")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_partners_district_tehsil" ON "partners" ("district", "tehsil")`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."partner_members_member_role_enum" AS ENUM('admin', 'manager')`,
    );
    await queryRunner.query(
      `CREATE TABLE "partner_members" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "partner_id" uuid NOT NULL, "user_id" uuid NOT NULL, "member_role" "public"."partner_members_member_role_enum" NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_partner_members_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_members_partner_id" ON "partner_members" ("partner_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_partner_members_user_id" ON "partner_members" ("user_id")`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."partner_settlements_status_enum" AS ENUM('requested', 'proof_submitted', 'received', 'cancelled')`,
    );
    await queryRunner.query(
      `CREATE TABLE "partner_settlements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "partner_id" uuid NOT NULL, "status" "public"."partner_settlements_status_enum" NOT NULL DEFAULT 'requested', "period_start" date NOT NULL, "period_end" date NOT NULL, "due_date" date NOT NULL, "amount" numeric(12,2) NOT NULL, "transaction_count" integer NOT NULL, "payment_proof_url" character varying(512), "payment_proof_public_id" character varying(255), "submitted_at" TIMESTAMP WITH TIME ZONE, "received_at" TIMESTAMP WITH TIME ZONE, "received_by_user_id" uuid, "cancelled_at" TIMESTAMP WITH TIME ZONE, "created_by_user_id" uuid, "note" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_partner_settlements_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_settlements_partner_id" ON "partner_settlements" ("partner_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_settlements_status" ON "partner_settlements" ("status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_settlements_due_date" ON "partner_settlements" ("due_date")`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."partner_transactions_status_enum" AS ENUM('completed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "partner_transactions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "invoice_number" character varying(32) NOT NULL, "partner_id" uuid NOT NULL, "smart_card_id" uuid, "card_number" character varying(64) NOT NULL, "customer_user_id" uuid, "recorded_by_user_id" uuid, "status" "public"."partner_transactions_status_enum" NOT NULL DEFAULT 'completed', "bill_amount" numeric(12,2) NOT NULL, "discount_percent_snapshot" numeric(5,2) NOT NULL, "max_discount_amount_snapshot" numeric(12,2), "discount_amount" numeric(12,2) NOT NULL, "net_amount" numeric(12,2) NOT NULL, "commission_percent_snapshot" numeric(5,2) NOT NULL, "commission_amount" numeric(12,2) NOT NULL, "settlement_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_partner_transactions_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_partner_transactions_invoice_number" ON "partner_transactions" ("invoice_number")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_transactions_partner_id" ON "partner_transactions" ("partner_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_transactions_status" ON "partner_transactions" ("status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_transactions_created_at" ON "partner_transactions" ("created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_transactions_card_number" ON "partner_transactions" ("card_number")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_transactions_customer_user_id" ON "partner_transactions" ("customer_user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_partner_transactions_settlement_id" ON "partner_transactions" ("settlement_id")`,
    );

    await queryRunner.query(
      `ALTER TABLE "partner_members" ADD CONSTRAINT "FK_partner_members_partner_id" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_members" ADD CONSTRAINT "FK_partner_members_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_settlements" ADD CONSTRAINT "FK_partner_settlements_partner_id" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_settlements" ADD CONSTRAINT "FK_partner_settlements_received_by_user_id" FOREIGN KEY ("received_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_settlements" ADD CONSTRAINT "FK_partner_settlements_created_by_user_id" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_partner_id" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_smart_card_id" FOREIGN KEY ("smart_card_id") REFERENCES "smart_cards"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_customer_user_id" FOREIGN KEY ("customer_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_recorded_by_user_id" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_settlement_id" FOREIGN KEY ("settlement_id") REFERENCES "partner_settlements"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_settlement_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_recorded_by_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_customer_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_smart_card_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_partner_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_settlements" DROP CONSTRAINT "FK_partner_settlements_created_by_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_settlements" DROP CONSTRAINT "FK_partner_settlements_received_by_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_settlements" DROP CONSTRAINT "FK_partner_settlements_partner_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_members" DROP CONSTRAINT "FK_partner_members_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_members" DROP CONSTRAINT "FK_partner_members_partner_id"`,
    );

    await queryRunner.query(`DROP TABLE "partner_transactions"`);
    await queryRunner.query(`DROP TYPE "public"."partner_transactions_status_enum"`);
    await queryRunner.query(`DROP TABLE "partner_settlements"`);
    await queryRunner.query(`DROP TYPE "public"."partner_settlements_status_enum"`);
    await queryRunner.query(`DROP TABLE "partner_members"`);
    await queryRunner.query(`DROP TYPE "public"."partner_members_member_role_enum"`);
    await queryRunner.query(`DROP TABLE "partners"`);
    await queryRunner.query(`DROP TYPE "public"."partners_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."partners_payment_frequency_enum"`);
    await queryRunner.query(`DROP TYPE "public"."partners_business_type_enum"`);

    // Postgres cannot remove a value from an enum type, so 'partner' stays on users_role_enum after rollback.
  }
}
