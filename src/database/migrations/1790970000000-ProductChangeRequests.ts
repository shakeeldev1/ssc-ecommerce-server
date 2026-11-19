import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Admin change requests for vendor products.
 *  - product_change_requests: proposed field changes, waiting for the vendor's accept or reject.
 *  - A partial unique index allows at most one pending request per product.
 */
export class ProductChangeRequests1790970000000 implements MigrationInterface {
  name = 'ProductChangeRequests1790970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "product_change_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "requested_by_user_id" uuid, "status" character varying(16) NOT NULL DEFAULT 'pending', "proposed_changes" jsonb NOT NULL, "admin_message" text, "vendor_response" text, "resolved_by_user_id" uuid, "resolved_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_product_change_requests_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_change_requests" ADD CONSTRAINT "FK_product_change_requests_product" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_product_change_requests_product_id" ON "product_change_requests" ("product_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_product_change_requests_one_pending" ON "product_change_requests" ("product_id") WHERE "status" = 'pending'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "UQ_product_change_requests_one_pending"`);
    await queryRunner.query(`DROP INDEX "IDX_product_change_requests_product_id"`);
    await queryRunner.query(`ALTER TABLE "product_change_requests" DROP CONSTRAINT "FK_product_change_requests_product"`);
    await queryRunner.query(`DROP TABLE "product_change_requests"`);
  }
}
