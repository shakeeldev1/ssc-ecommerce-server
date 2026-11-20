import { MigrationInterface, QueryRunner } from 'typeorm';

/** The store's own details and dispatch address. One row, created when an admin first saves it. */
export class StoreProfile1791400000000 implements MigrationInterface {
  name = 'StoreProfile1791400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "store_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "key" character varying(32) NOT NULL, "name" character varying(120) NOT NULL, "phone" character varying(32) NOT NULL, "address_line1" character varying(255) NOT NULL, "address_line2" character varying(255), "city" character varying(100) NOT NULL, "state" character varying(100) NOT NULL, "postal_code" character varying(20), "country" character varying(100) NOT NULL DEFAULT 'Pakistan', "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_store_profiles_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_store_profiles_key" ON "store_profiles" ("key")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "store_profiles"`);
  }
}
