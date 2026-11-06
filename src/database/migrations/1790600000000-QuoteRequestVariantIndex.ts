import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Indexes the variant foreign key that the vendor's incoming-RFQ list filters on
 * (`quote_requests.product_variant_id IN (...)`), so it does not scan the whole table.
 */
export class QuoteRequestVariantIndex1790600000000 implements MigrationInterface {
  name = 'QuoteRequestVariantIndex1790600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_quote_requests_product_variant_id" ON "quote_requests" ("product_variant_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_quote_requests_product_variant_id"`);
  }
}
