import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phases 3 to 5 of the commission design (section 16): vendor card discount, per-line vendor
 * commission and payable, commission outbox to the card system, vendor payout requests,
 * payable adjustments for reversals after a request, and replay protection for paid notices.
 */
export class VendorCommission1791950000000 implements MigrationInterface {
  name = 'VendorCommission1791950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---- Products: the vendor's declared card-holder discount (0 to 100).
    await queryRunner.query(
      `ALTER TABLE "products" ADD "vendor_card_discount_percent" numeric(5,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "CHK_products_vendor_card_discount_percent"
         CHECK ("vendor_card_discount_percent" IS NULL OR ("vendor_card_discount_percent" >= 0 AND "vendor_card_discount_percent" <= 100))`,
    );

    // ---- Orders: total vendor-funded card discount.
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "vendor_card_discount_amount" numeric(12,2) NOT NULL DEFAULT 0`,
    );

    // ---- Order items: per-line pricing, commission, vendor payable and payout state.
    await queryRunner.query(`ALTER TABLE "order_items" ADD "listed_amount" numeric(12,2)`);
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "vendor_card_discount_amount" numeric(12,2) NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "commission_amount" numeric(12,2) NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(`ALTER TABLE "order_items" ADD "vendor_payable_amount" numeric(12,2)`);
    await queryRunner.query(`ALTER TABLE "order_items" ADD "commission_agreement_id" uuid`);
    await queryRunner.query(`ALTER TABLE "order_items" ADD "commission_agreement_version" integer`);
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "payout_status" character varying(16) NOT NULL DEFAULT 'unpaid'`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "CHK_order_items_payout_status"
         CHECK ("payout_status" IN ('unpaid', 'requested', 'paid', 'reversed'))`,
    );
    await queryRunner.query(`ALTER TABLE "order_items" ADD "payout_request_id" uuid`);
    await queryRunner.query(
      `CREATE INDEX "IDX_order_items_vendor_payout" ON "order_items" ("vendor_id", "payout_status")`,
    );

    // ---- Vendor payout requests (design 5.3 / 16.6).
    await queryRunner.query(`
      CREATE TABLE "commission_payout_requests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "beneficiary_type" character varying(16) NOT NULL,
        "beneficiary_id" character varying(64) NOT NULL,
        "amount" numeric(12,2) NOT NULL,
        "status" character varying(16) NOT NULL,
        "requested_by" uuid NOT NULL,
        "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "decided_by" uuid,
        "decided_at" TIMESTAMP WITH TIME ZONE,
        "reference" character varying(120),
        "proof_url" character varying(500),
        "rejection_reason" character varying(500),
        "paid_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_commission_payout_requests" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_commission_payout_requests_status"
          CHECK ("status" IN ('requested', 'approved', 'paid', 'rejected')),
        CONSTRAINT "CHK_commission_payout_requests_amount" CHECK ("amount" > 0)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_commission_payout_requests_beneficiary" ON "commission_payout_requests" ("beneficiary_type", "beneficiary_id", "status")`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_order_items_payout_request"
         FOREIGN KEY ("payout_request_id") REFERENCES "commission_payout_requests"("id") ON DELETE SET NULL`,
    );

    // ---- Payable adjustments for reversals after a request (one per order item).
    await queryRunner.query(`
      CREATE TABLE "vendor_payable_adjustments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "vendor_id" uuid NOT NULL,
        "order_item_id" uuid NOT NULL,
        "amount" numeric(12,2) NOT NULL,
        "status" character varying(16) NOT NULL,
        "payout_request_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_vendor_payable_adjustments" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_vendor_payable_adjustments_order_item" UNIQUE ("order_item_id"),
        CONSTRAINT "CHK_vendor_payable_adjustments_status"
          CHECK ("status" IN ('pending', 'applied', 'final')),
        CONSTRAINT "CHK_vendor_payable_adjustments_amount" CHECK ("amount" < 0),
        CONSTRAINT "FK_vendor_payable_adjustments_vendor"
          FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_vendor_payable_adjustments_order_item"
          FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_vendor_payable_adjustments_request"
          FOREIGN KEY ("payout_request_id") REFERENCES "commission_payout_requests"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_vendor_payable_adjustments_vendor" ON "vendor_payable_adjustments" ("vendor_id", "status")`,
    );

    // ---- Outbox of commission events for the card system (design 16.2).
    await queryRunner.query(`
      CREATE TABLE "commission_outbox" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "event_id" uuid NOT NULL,
        "line_id" uuid NOT NULL,
        "event_type" character varying(32) NOT NULL,
        "payload" jsonb NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'pending',
        "attempts" integer NOT NULL DEFAULT 0,
        "last_error" character varying(500),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "sent_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_commission_outbox" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_commission_outbox_event_id" UNIQUE ("event_id"),
        CONSTRAINT "CHK_commission_outbox_status" CHECK ("status" IN ('pending', 'sent'))
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_commission_outbox_line_event" ON "commission_outbox" ("line_id", "event_type")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_commission_outbox_status" ON "commission_outbox" ("status", "created_at")`,
    );

    // ---- Replay protection for paid notices from the card system (design 16.3).
    await queryRunner.query(`
      CREATE TABLE "processed_commission_payout_notices" (
        "event_id" uuid NOT NULL,
        "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_processed_commission_payout_notices" PRIMARY KEY ("event_id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "processed_commission_payout_notices"`);
    await queryRunner.query(`DROP TABLE "commission_outbox"`);
    await queryRunner.query(`DROP TABLE "vendor_payable_adjustments"`);
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP CONSTRAINT "FK_order_items_payout_request"`,
    );
    await queryRunner.query(`DROP TABLE "commission_payout_requests"`);
    await queryRunner.query(`DROP INDEX "IDX_order_items_vendor_payout"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "payout_request_id"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP CONSTRAINT "CHK_order_items_payout_status"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "payout_status"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "commission_agreement_version"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "commission_agreement_id"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "vendor_payable_amount"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "commission_amount"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "vendor_card_discount_amount"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "listed_amount"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "vendor_card_discount_amount"`);
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "CHK_products_vendor_card_discount_percent"`,
    );
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN "vendor_card_discount_percent"`);
  }
}
