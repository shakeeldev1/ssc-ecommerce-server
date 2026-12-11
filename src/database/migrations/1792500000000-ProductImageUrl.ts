import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets vendors and admins add product and variant images by pasting a link.
 * - product_images.public_id: nullable, because link-only images have no Cloudinary id.
 * - product_images.url and product_variants.image_url: widened from 500 to 2048 characters to match
 *   the maximum link length the validator accepts. Existing values are unchanged.
 * Existing rows keep their values; nothing is backfilled.
 * Nothing here runs automatically. Apply it with the normal migration run after review.
 */
export class ProductImageUrl1792500000000 implements MigrationInterface {
  name = 'ProductImageUrl1792500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "product_images"
        ALTER COLUMN "public_id" DROP NOT NULL,
        ALTER COLUMN "url" TYPE varchar(2048)
    `);
    await queryRunner.query(`
      ALTER TABLE "product_variants"
        ALTER COLUMN "image_url" TYPE varchar(2048)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Refuse rather than silently delete: link-only images would have no Cloudinary id to restore.
    const linkOnly = await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "product_images" WHERE "public_id" IS NULL`,
    );
    if (linkOnly[0]?.count > 0) {
      throw new Error(
        'ProductImageUrl down: link-only product images exist. Remove them before rolling back.',
      );
    }
    await queryRunner.query(`
      ALTER TABLE "product_images"
        ALTER COLUMN "public_id" SET NOT NULL,
        ALTER COLUMN "url" TYPE varchar(500)
    `);
    await queryRunner.query(`
      ALTER TABLE "product_variants"
        ALTER COLUMN "image_url" TYPE varchar(500)
    `);
  }
}
