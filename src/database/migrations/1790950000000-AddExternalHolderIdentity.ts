import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stable holder identity from the card system, and the administrative area used
 * to target offers. Additive: three nullable columns and a non-unique index. The
 * index is not unique because existing data may already contain repeats; the
 * duplicate-holder rule is enforced in the activation service.
 */
export class AddExternalHolderIdentity1790950000000 implements MigrationInterface {
  name = 'AddExternalHolderIdentity1790950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "student_profiles" ADD "external_holder_id" character varying(64)`,
    );
    await queryRunner.query(
      `ALTER TABLE "student_profiles" ADD "external_province" character varying(100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "student_profiles" ADD "external_district" character varying(100)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_student_profiles_external_holder_id" ON "student_profiles" ("external_holder_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_student_profiles_external_holder_id"`);
    await queryRunner.query(`ALTER TABLE "student_profiles" DROP COLUMN "external_district"`);
    await queryRunner.query(`ALTER TABLE "student_profiles" DROP COLUMN "external_province"`);
    await queryRunner.query(`ALTER TABLE "student_profiles" DROP COLUMN "external_holder_id"`);
  }
}
