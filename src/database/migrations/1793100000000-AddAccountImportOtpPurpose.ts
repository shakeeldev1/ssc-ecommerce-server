import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the `account_import` OTP purpose to the `otps_purpose_enum` type.
 *
 * The cross-site account-import flow sends a store OTP with purpose
 * `account_import`, but the enum shipped in InitialSchema only had
 * email_verification / phone_verification / password_reset. Without this value
 * the INSERT fails with "invalid input value for enum", surfacing as a 500 on
 * POST /card-activation/import/request-otp. This backfills the missing value.
 *
 * PostgreSQL cannot remove a value from an enum type, so `down` leaves
 * `account_import` in place; it is harmless if the code is rolled back.
 */
export class AddAccountImportOtpPurpose1793100000000 implements MigrationInterface {
  name = 'AddAccountImportOtpPurpose1793100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."otps_purpose_enum" ADD VALUE IF NOT EXISTS 'account_import'`,
    );
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Intentionally empty: PostgreSQL cannot drop an enum value, and leaving it is harmless.
  }
}
