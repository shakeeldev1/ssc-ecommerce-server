import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cash-on-delivery orders now wait for each vendor to accept their own lines.
 * - order_items.vendor_accepted_at: when the owning vendor accepted this line. Null until then.
 * Existing rows are left null. Pending COD orders created before this migration therefore need
 * their vendors to accept them (or an admin to confirm them).
 * Password reset needs no schema change: it reuses the OTP and refresh-token tables.
 * Nothing here runs automatically. Apply it with the normal migration run after review.
 */
export class AuthAndCod1792600000000 implements MigrationInterface {
  name = 'AuthAndCod1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "order_items"
        ADD COLUMN "vendor_accepted_at" TIMESTAMPTZ NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "vendor_accepted_at"`);
  }
}
