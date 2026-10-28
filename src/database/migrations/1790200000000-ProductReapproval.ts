import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the `changes_requested` review state and a per-product approval history table.
 *
 * PostgreSQL cannot remove a value from an enum type, so `down` leaves `changes_requested` in
 * place. Delete any products still in that state before reverting this migration.
 */
export class ProductReapproval1790200000000 implements MigrationInterface {
  name = 'ProductReapproval1790200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."products_approval_status_enum" ADD VALUE IF NOT EXISTS 'changes_requested'`,
    );
    await queryRunner.query(
      `CREATE TABLE "product_approval_history" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "from_status" character varying(32), "to_status" character varying(32) NOT NULL, "actor_user_id" uuid, "reason" text, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_product_approval_history_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_product_approval_history_product_id" ON "product_approval_history" ("product_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_approval_history" ADD CONSTRAINT "FK_product_approval_history_product" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "product_approval_history" DROP CONSTRAINT "FK_product_approval_history_product"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_product_approval_history_product_id"`);
    await queryRunner.query(`DROP TABLE "product_approval_history"`);
  }
}
