import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Money safety, phase B (docs/money-safety-plan.md section 5).
 * - vendors.bank_change_pending: a vendor bank edit waits here for an admin (M3). Live bank fields are
 *   unchanged until approval.
 * - cod_remittances.adjusts_remittance_id + reason: linked COD corrections (H13). The original row is
 *   never edited; an adjustment row points at it.
 * - money_approvals backfill: payouts already approved under the single-admin rule are recorded as
 *   fully approved, so existing paid and approved requests keep their state under the new mark-paid check.
 * Nothing here runs automatically. Apply it with the normal migration run after review.
 */
export class MoneySafetyB1792200000002 implements MigrationInterface {
  name = 'MoneySafetyB1792200000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "vendors" ADD "bank_change_pending" jsonb`);

    await queryRunner.query(`ALTER TABLE "cod_remittances" ADD "adjusts_remittance_id" uuid`);
    await queryRunner.query(`ALTER TABLE "cod_remittances" ADD "reason" varchar(500)`);
    await queryRunner.query(
      `ALTER TABLE "cod_remittances" ADD CONSTRAINT "FK_cod_remittances_adjusts"
         FOREIGN KEY ("adjusts_remittance_id") REFERENCES "cod_remittances"("id") ON DELETE RESTRICT`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cod_remittances_adjusts" ON "cod_remittances" ("adjusts_remittance_id")`,
    );

    await queryRunner.query(`
      INSERT INTO "money_approvals"
        ("entity_type", "entity_id", "amount", "requires_second", "requested_by",
         "first_approved_by", "first_approved_at")
      SELECT 'payout', "id", "amount", false, "requested_by", "decided_by", "decided_at"
        FROM "commission_payout_requests"
       WHERE "status" IN ('approved', 'paid') AND "decided_by" IS NOT NULL
      ON CONFLICT ("entity_type", "entity_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The approval backfill is not reversed: those rows record approvals that really happened.
    await queryRunner.query(`DROP INDEX "IDX_cod_remittances_adjusts"`);
    await queryRunner.query(`ALTER TABLE "cod_remittances" DROP CONSTRAINT "FK_cod_remittances_adjusts"`);
    await queryRunner.query(`ALTER TABLE "cod_remittances" DROP COLUMN "reason"`);
    await queryRunner.query(`ALTER TABLE "cod_remittances" DROP COLUMN "adjusts_remittance_id"`);
    await queryRunner.query(`ALTER TABLE "vendors" DROP COLUMN "bank_change_pending"`);
  }
}
