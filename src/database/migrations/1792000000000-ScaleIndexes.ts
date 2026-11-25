import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Scale work (S1): indexes for large catalogues, trigram name search, and products.min_price
 * so the storefront can sort by price in SQL across pages.
 *
 * The pg_trgm extension is left installed on down(): other objects may depend on it.
 */
export class ScaleIndexes1792000000000 implements MigrationInterface {
  name = 'ScaleIndexes1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

    await queryRunner.query(`ALTER TABLE "products" ADD "min_price" numeric(12,2)`);
    // Backfill: the cheapest active variant of each product.
    await queryRunner.query(`
      UPDATE "products" p
      SET "min_price" = sub.min_price
      FROM (
        SELECT "product_id", MIN("price") AS min_price
        FROM "product_variants"
        WHERE "is_active" = true
        GROUP BY "product_id"
      ) sub
      WHERE sub."product_id" = p."id"
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_orders_status_created_at" ON "orders" ("status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_products_active_created_at" ON "products" ("is_active", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_products_approval_created_at" ON "products" ("approval_status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_products_min_price" ON "products" ("min_price")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_vendors_status_created_at" ON "vendors" ("status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_audit_logs_entity_created_at" ON "audit_logs" ("entity_name", "entity_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_product_variants_price" ON "product_variants" ("price")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_products_name_trgm" ON "products" USING gin ("name" gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_vendors_business_name_trgm" ON "vendors" USING gin ("business_name" gin_trgm_ops)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_vendors_business_name_trgm"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_products_name_trgm"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_product_variants_price"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_audit_logs_entity_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_vendors_status_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_products_min_price"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_products_approval_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_products_active_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_orders_status_created_at"`);
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN "min_price"`);
  }
}
