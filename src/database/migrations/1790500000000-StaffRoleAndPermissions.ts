import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds the staff role and the permission list that staff accounts are granted. */
export class StaffRoleAndPermissions1790500000000 implements MigrationInterface {
  name = 'StaffRoleAndPermissions1790500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."users_role_enum" ADD VALUE IF NOT EXISTS 'staff'`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "permissions" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres cannot remove a value from an enum type, so the 'staff' value stays after rollback.
    // Existing staff accounts keep their role but lose their permissions.
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "permissions"`);
  }
}
