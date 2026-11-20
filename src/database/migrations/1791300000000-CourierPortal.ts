import { MigrationInterface, QueryRunner } from 'typeorm';

/** Courier company logins: a new `courier` role, and each courier user's link to their courier company. */
export class CourierPortal1791300000000 implements MigrationInterface {
  name = 'CourierPortal1791300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."users_role_enum" ADD VALUE IF NOT EXISTS 'courier'`,
    );
    await queryRunner.query(`ALTER TABLE "users" ADD "courier_id" uuid`);
    await queryRunner.query(`CREATE INDEX "IDX_users_courier_id" ON "users" ("courier_id")`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_users_courier" FOREIGN KEY ("courier_id") REFERENCES "courier_companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  /** The `courier` enum value stays: Postgres cannot remove an enum value. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_users_courier"`);
    await queryRunner.query(`DROP INDEX "IDX_users_courier_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "courier_id"`);
  }
}
