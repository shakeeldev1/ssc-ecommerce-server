import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stock counters can never go negative (enforced by the database, not just application code),
 * and checkout accepts an Idempotency-Key so retried requests cannot create a second order.
 *
 * Fails on a database that already holds negative stock counters; correct those rows first.
 */
export class StockAtomicityAndIdempotency1790100000000 implements MigrationInterface {
  name = 'StockAtomicityAndIdempotency1790100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inventories" ADD CONSTRAINT "CHK_inventories_available_non_negative" CHECK ("available_quantity" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" ADD CONSTRAINT "CHK_inventories_reserved_non_negative" CHECK ("reserved_quantity" >= 0)`,
    );
    await queryRunner.query(`ALTER TABLE "orders" ADD "idempotency_key" character varying(128)`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_orders_user_idempotency_key" ON "orders" ("user_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_orders_user_idempotency_key"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "idempotency_key"`);
    await queryRunner.query(
      `ALTER TABLE "inventories" DROP CONSTRAINT "CHK_inventories_reserved_non_negative"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventories" DROP CONSTRAINT "CHK_inventories_available_non_negative"`,
    );
  }
}
