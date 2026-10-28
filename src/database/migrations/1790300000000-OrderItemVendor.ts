import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Snapshots the owning vendor onto each order line, so vendor order views and fulfillment check
 * the vendor recorded at purchase time instead of re-deriving it from the current catalogue.
 * Existing lines are backfilled from their product; platform-owned lines stay null.
 */
export class OrderItemVendor1790300000000 implements MigrationInterface {
  name = 'OrderItemVendor1790300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "order_items" ADD "vendor_id" uuid`);
    await queryRunner.query(
      `UPDATE "order_items" AS oi SET "vendor_id" = p."vendor_id" FROM "product_variants" AS pv JOIN "products" AS p ON p."id" = pv."product_id" WHERE pv."id" = oi."product_variant_id"`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_order_items_vendor_id" ON "order_items" ("vendor_id")`);
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_order_items_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "order_items" DROP CONSTRAINT "FK_order_items_vendor"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_order_items_vendor_id"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "vendor_id"`);
  }
}
