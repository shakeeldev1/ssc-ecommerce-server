import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Allows only one open (requested) return or exchange per order, so two concurrent requests cannot
 * both be accepted. Existing data must already satisfy this; resolve duplicate open requests first.
 */
export class ReturnHardening1790400000000 implements MigrationInterface {
  name = 'ReturnHardening1790400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_return_requests_open_per_order" ON "return_requests" ("order_channel", "order_id") WHERE "status" = 'requested'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_return_requests_open_per_order"`);
  }
}
