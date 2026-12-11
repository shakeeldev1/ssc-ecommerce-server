import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional photo per product variant. A variant with no image keeps showing the product gallery,
 * so single products and existing variants are unaffected.
 * - product_variants.image_url: the shopper-facing Cloudinary URL (null = use the product gallery).
 * - product_variants.image_public_id: the Cloudinary id, kept so the image can be replaced or deleted.
 * Both columns are nullable and have no default, so the migration does not touch existing rows.
 * Nothing here runs automatically. Apply it with the normal migration run after review.
 */
export class VariantImages1792400000000 implements MigrationInterface {
  name = 'VariantImages1792400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "product_variants"
        ADD "image_url" varchar(500),
        ADD "image_public_id" varchar(255)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "product_variants"
        DROP COLUMN "image_public_id",
        DROP COLUMN "image_url"
    `);
  }
}
