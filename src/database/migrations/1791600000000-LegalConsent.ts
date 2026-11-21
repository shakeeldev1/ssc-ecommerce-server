import { MigrationInterface, QueryRunner } from 'typeorm';

/** Records when each account agreed to the Terms and Privacy Policy, and which version of them. */
export class LegalConsent1791600000000 implements MigrationInterface {
  name = 'LegalConsent1791600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "terms_accepted_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD "privacy_accepted_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "users" ADD "legal_version" character varying(16)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "legal_version"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "privacy_accepted_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "terms_accepted_at"`);
  }
}
