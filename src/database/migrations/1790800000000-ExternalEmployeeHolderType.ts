import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the 'employee' holder type (corporate cards synced from the external
 * Student Smart Card system) to both enum columns that store holder types:
 *  - student_profiles.external_holder_type
 *  - card_discount_settings.holder_type (its row is created on demand, disabled at 0%)
 *
 * Postgres cannot remove a value from an enum, so down() leaves the value in
 * place. An unused enum value is harmless.
 */
export class ExternalEmployeeHolderType1790800000000 implements MigrationInterface {
  name = 'ExternalEmployeeHolderType1790800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."student_profiles_external_holder_type_enum" ADD VALUE IF NOT EXISTS 'employee'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."card_discount_settings_holder_type_enum" ADD VALUE IF NOT EXISTS 'employee'`,
    );
  }

  public async down(): Promise<void> {
    // Intentionally empty: Postgres does not support removing enum values.
  }
}
