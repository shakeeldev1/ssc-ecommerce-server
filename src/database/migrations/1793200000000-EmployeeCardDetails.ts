import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stores employee (corporate) card details synced from the issuer, so the SS
 * smart card can render an employee card face identically to the issuing
 * system (company, designation, department, branch). All nullable - these are
 * null for student and individual holders, and older synced profiles have no
 * value until the next card refresh.
 */
export class EmployeeCardDetails1793200000000 implements MigrationInterface {
  name = 'EmployeeCardDetails1793200000000';

  private readonly columns: ReadonlyArray<[string, string]> = [
    ['external_company_name', 'character varying(200)'],
    ['external_designation', 'character varying(120)'],
    ['external_department', 'character varying(120)'],
    ['external_branch_location', 'character varying(200)'],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [name, type] of this.columns) {
      await queryRunner.query(
        `ALTER TABLE "student_profiles" ADD COLUMN IF NOT EXISTS "${name}" ${type}`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [name] of [...this.columns].reverse()) {
      await queryRunner.query(`ALTER TABLE "student_profiles" DROP COLUMN IF EXISTS "${name}"`);
    }
  }
}
