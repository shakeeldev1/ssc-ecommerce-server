import { MigrationInterface, QueryRunner } from 'typeorm';

/** Courier admins: a flag on a courier login that lets it manage the logins of its own courier company. */
export class CourierRoles1791500000000 implements MigrationInterface {
  name = 'CourierRoles1791500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "is_courier_admin" boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "is_courier_admin"`);
  }
}
