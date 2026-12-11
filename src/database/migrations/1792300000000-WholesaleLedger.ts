import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Money safety, M5: wholesale sales use the same vendor commission, payout and reversal flow as retail.
 * - wholesale_order_items: vendor and commission fields, the same as order_items (vendor, listed amount,
 *   commission, vendor payable, agreement snapshot, payout status and request).
 * - vendor_payable_adjustments: a reversal can reference a wholesale line. order_item_id becomes nullable,
 *   and a check makes exactly one of the two line references set.
 * Existing wholesale lines are NOT backfilled: they were never commissioned to a vendor, so they stay
 * outside the vendor ledger (their vendor_id stays null).
 * Lines written by the ledger use source_type 'wholesale_order_item' (commission_ledger_lines.source_type
 * is varchar(32), so no change is needed there).
 * Nothing here runs automatically. Apply it with the normal migration run after review.
 */
export class WholesaleLedger1792300000000 implements MigrationInterface {
  name = 'WholesaleLedger1792300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "wholesale_order_items"
        ADD "vendor_id" uuid,
        ADD "listed_amount" numeric(12,2),
        ADD "vendor_card_discount_amount" numeric(12,2) NOT NULL DEFAULT 0,
        ADD "commission_amount" numeric(12,2) NOT NULL DEFAULT 0,
        ADD "vendor_payable_amount" numeric(12,2),
        ADD "commission_agreement_id" uuid,
        ADD "commission_agreement_version" integer,
        ADD "payout_status" varchar(16) NOT NULL DEFAULT 'unpaid',
        ADD "payout_request_id" uuid
    `);
    await queryRunner.query(
      `ALTER TABLE "wholesale_order_items" ADD CONSTRAINT "CHK_wholesale_order_items_payout_status"
         CHECK ("payout_status" IN ('unpaid', 'requested', 'paid', 'reversed'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "wholesale_order_items" ADD CONSTRAINT "FK_wholesale_order_items_vendor"
         FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "wholesale_order_items" ADD CONSTRAINT "FK_wholesale_order_items_payout_request"
         FOREIGN KEY ("payout_request_id") REFERENCES "commission_payout_requests"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_wholesale_order_items_vendor_id" ON "wholesale_order_items" ("vendor_id")`,
    );

    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" ADD "wholesale_order_item_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" ALTER COLUMN "order_item_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" ADD CONSTRAINT "FK_vendor_payable_adjustments_wholesale_item"
         FOREIGN KEY ("wholesale_order_item_id") REFERENCES "wholesale_order_items"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" ADD CONSTRAINT "CHK_vendor_payable_adjustments_one_line"
         CHECK (num_nonnulls("order_item_id", "wholesale_order_item_id") = 1)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_vendor_payable_adjustments_wholesale_item"
         ON "vendor_payable_adjustments" ("wholesale_order_item_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Refuses to run while wholesale adjustments exist: removing them would delete money rows (docs section 6).
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM "vendor_payable_adjustments" WHERE "order_item_id" IS NULL) THEN
          RAISE EXCEPTION 'WholesaleLedger cannot be reverted while wholesale payable adjustments exist';
        END IF;
      END $$;
    `);
    await queryRunner.query(`DROP INDEX "IDX_vendor_payable_adjustments_wholesale_item"`);
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" DROP CONSTRAINT "CHK_vendor_payable_adjustments_one_line"`,
    );
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" DROP CONSTRAINT "FK_vendor_payable_adjustments_wholesale_item"`,
    );
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" ALTER COLUMN "order_item_id" SET NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE "vendor_payable_adjustments" DROP COLUMN "wholesale_order_item_id"`);

    await queryRunner.query(`DROP INDEX "IDX_wholesale_order_items_vendor_id"`);
    await queryRunner.query(
      `ALTER TABLE "wholesale_order_items" DROP CONSTRAINT "FK_wholesale_order_items_payout_request"`,
    );
    await queryRunner.query(`ALTER TABLE "wholesale_order_items" DROP CONSTRAINT "FK_wholesale_order_items_vendor"`);
    await queryRunner.query(
      `ALTER TABLE "wholesale_order_items" DROP CONSTRAINT "CHK_wholesale_order_items_payout_status"`,
    );
    await queryRunner.query(`
      ALTER TABLE "wholesale_order_items"
        DROP COLUMN "payout_request_id",
        DROP COLUMN "payout_status",
        DROP COLUMN "commission_agreement_version",
        DROP COLUMN "commission_agreement_id",
        DROP COLUMN "vendor_payable_amount",
        DROP COLUMN "commission_amount",
        DROP COLUMN "vendor_card_discount_amount",
        DROP COLUMN "listed_amount",
        DROP COLUMN "vendor_id"
    `);
  }
}
