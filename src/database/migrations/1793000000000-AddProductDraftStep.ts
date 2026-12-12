import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the `draft` approval state. A product created in the Add product wizard is a draft until its
 * owner submits it, so unfinished listings never reach the admin review queue.
 *
 * PostgreSQL cannot remove a value from an enum type, so `down` leaves `draft` in place. Drafts
 * are not shown to admins as review items, so the value is harmless if the code is rolled back.
 */
export class AddProductDraftStep1793000000000 implements MigrationInterface {
  name = 'AddProductDraftStep1793000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."products_approval_status_enum" ADD VALUE IF NOT EXISTS 'draft'`,
    );
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Intentionally empty: see the note above.
  }
}
