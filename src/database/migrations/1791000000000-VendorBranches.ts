import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Vendor branches. Each vendor gets a main branch. Existing vendors are backfilled with a "Main
 * branch" that uses the vendor's contact phone; its address stays empty until the vendor completes it.
 */
export class VendorBranches1791000000000 implements MigrationInterface {
  name = 'VendorBranches1791000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "vendor_branches" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "vendor_id" uuid NOT NULL, "name" character varying(120) NOT NULL, "address_line1" character varying(255), "address_line2" character varying(255), "city" character varying(100), "state" character varying(100), "postal_code" character varying(20), "country" character varying(100) NOT NULL DEFAULT 'Pakistan', "phone" character varying(32) NOT NULL, "email" character varying(255), "operating_hours" character varying(255), "is_primary" boolean NOT NULL DEFAULT false, "status" character varying(16) NOT NULL DEFAULT 'active', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_vendor_branches_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "vendor_branches" ADD CONSTRAINT "FK_vendor_branches_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_vendor_branches_vendor_name" ON "vendor_branches" ("vendor_id", "name")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_vendor_branches_primary" ON "vendor_branches" ("vendor_id") WHERE "is_primary"`,
    );

    await queryRunner.query(
      `INSERT INTO "vendor_branches" ("vendor_id", "name", "country", "phone", "is_primary", "status") SELECT "id", 'Main branch', 'Pakistan', "contact_phone", true, 'active' FROM "vendors"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "UQ_vendor_branches_primary"`);
    await queryRunner.query(`DROP INDEX "UQ_vendor_branches_vendor_name"`);
    await queryRunner.query(
      `ALTER TABLE "vendor_branches" DROP CONSTRAINT "FK_vendor_branches_vendor"`,
    );
    await queryRunner.query(`DROP TABLE "vendor_branches"`);
  }
}
