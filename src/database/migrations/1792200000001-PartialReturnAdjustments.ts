import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partial-quantity returns (docs/money-safety-plan.md M1).
 * A line can now be returned in parts, so one order line may get several vendor payable adjustments
 * (one per partial return). The one-adjustment-per-line unique constraint is replaced by a plain index.
 */
export class PartialReturnAdjustments1792200000001 implements MigrationInterface {
  name = 'PartialReturnAdjustments1792200000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" DROP CONSTRAINT IF EXISTS "UQ_vendor_payable_adjustments_order_item"`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_vendor_payable_adjustments_order_item" ON "vendor_payable_adjustments" ("order_item_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_vendor_payable_adjustments_order_item"`);
    await queryRunner.query(
      `ALTER TABLE "vendor_payable_adjustments" ADD CONSTRAINT "UQ_vendor_payable_adjustments_order_item" UNIQUE ("order_item_id")`,
    );
  }
}
