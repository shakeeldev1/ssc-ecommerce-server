import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Product-level pricing: a base price the vendor enters once, options that follow it unless they
 * have their own price, and quantity tiers for every option of a product (retail and wholesale).
 * Existing variant prices are kept as they are, so no order, commission or stock row changes.
 */
export class ProductPricingTiers1792900000000 implements MigrationInterface {
  name = 'ProductPricingTiers1792900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "products" ADD "base_price" numeric(12,2), ADD "base_compare_at_price" numeric(12,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variants" ADD "price_is_override" boolean NOT NULL DEFAULT false`,
    );

    // Base price = cheapest active option (the same value min_price already caches), with its compare-at price.
    await queryRunner.query(`
      UPDATE "products" p
         SET "base_price" = v.price,
             "base_compare_at_price" = v.compare_at_price
        FROM (
          SELECT DISTINCT ON (product_id) product_id, price, compare_at_price
            FROM "product_variants"
           WHERE is_active = true
           ORDER BY product_id, price ASC
        ) v
       WHERE v.product_id = p.id
    `);

    // An option whose price differs from its product's base price was set on purpose: keep it.
    await queryRunner.query(`
      UPDATE "product_variants" v
         SET "price_is_override" = true
        FROM "products" p
       WHERE p.id = v.product_id
         AND p.base_price IS NOT NULL
         AND v.price <> p.base_price
    `);

    await queryRunner.query(
      `CREATE TABLE "product_price_tiers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "product_id" uuid NOT NULL,
        "min_quantity" integer NOT NULL,
        "price_per_unit" numeric(12,2) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_product_price_tiers_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_product_price_tiers_product" FOREIGN KEY ("product_id")
          REFERENCES "products"("id") ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_product_price_tiers_product_id" ON "product_price_tiers" ("product_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_product_price_tiers_product_min" ON "product_price_tiers" ("product_id", "min_quantity")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "product_price_tiers"`,
    );
    if (count > 0) {
      throw new Error(
        'Refusing to drop product_price_tiers while product price tiers exist. Delete them first.',
      );
    }
    await queryRunner.query(`DROP TABLE "product_price_tiers"`);
    await queryRunner.query(`ALTER TABLE "product_variants" DROP COLUMN "price_is_override"`);
    await queryRunner.query(
      `ALTER TABLE "products" DROP COLUMN "base_compare_at_price", DROP COLUMN "base_price"`,
    );
  }
}
