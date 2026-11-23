import { MigrationInterface, QueryRunner } from 'typeorm';

/** Blood group chosen on the person's account. Existing accounts start as 'not_confirmed'. */
export class AddBloodGroup1791700000000 implements MigrationInterface {
  name = 'AddBloodGroup1791700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "blood_group" character varying(16) NOT NULL DEFAULT 'not_confirmed'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "blood_group"`);
  }
}
