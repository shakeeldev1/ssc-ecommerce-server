import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Branch-owned stock. A vendor variant's stock moves from the single store-wide row into one row per
 * branch that holds it. Existing vendor stock is assigned to each vendor's main branch, so nothing
 * changes for sellers until they add branches. Reservations and order lines record the branch that
 * holds or ships them.
 */
export class BranchStock1791100000000 implements MigrationInterface {
  name = 'BranchStock1791100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // inventories: one row per (variant, branch), with a null branch for store-owned stock.
    await queryRunner.query(`ALTER TABLE "inventories" ADD "branch_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "inventories" DROP CONSTRAINT IF EXISTS "REL_4f0621d2ad06f42e4ceda1b4d0"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_4f0621d2ad06f42e4ceda1b4d0"`);
    await queryRunner.query(
      `ALTER TABLE "inventories" ADD CONSTRAINT "FK_inventories_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_inventories_store_variant" ON "inventories" ("product_variant_id") WHERE "branch_id" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_inventories_branch_variant" ON "inventories" ("product_variant_id", "branch_id") WHERE "branch_id" IS NOT NULL`,
    );
    // Vendor variants: their existing single row belongs to the vendor's main branch.
    await queryRunner.query(
      `UPDATE "inventories" AS i SET "branch_id" = vb."id" FROM "product_variants" AS pv JOIN "products" AS p ON p."id" = pv."product_id" JOIN "vendor_branches" AS vb ON vb."vendor_id" = p."vendor_id" AND vb."is_primary" WHERE i."product_variant_id" = pv."id" AND p."vendor_id" IS NOT NULL`,
    );

    // Reservations: the branch whose stock is held (same mapping as the inventory row).
    await queryRunner.query(`ALTER TABLE "stock_reservations" ADD "branch_id" uuid`);
    await queryRunner.query(
      `UPDATE "stock_reservations" AS sr SET "branch_id" = i."branch_id" FROM "inventories" AS i WHERE i."product_variant_id" = sr."product_variant_id" AND i."branch_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_reservations" ADD CONSTRAINT "FK_stock_reservations_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    // Order lines: the branch that shipped a vendor's line is that vendor's main branch, as all stock was there.
    await queryRunner.query(`ALTER TABLE "order_items" ADD "branch_id" uuid`);
    await queryRunner.query(
      `UPDATE "order_items" AS oi SET "branch_id" = vb."id" FROM "vendor_branches" AS vb WHERE vb."vendor_id" = oi."vendor_id" AND vb."is_primary" AND oi."vendor_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_order_items_branch_id" ON "order_items" ("branch_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_order_items_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    // Wholesale lines have no vendor column, so they map through the variant's product.
    await queryRunner.query(`ALTER TABLE "wholesale_order_items" ADD "branch_id" uuid`);
    await queryRunner.query(
      `UPDATE "wholesale_order_items" AS woi SET "branch_id" = vb."id" FROM "product_variants" AS pv JOIN "products" AS p ON p."id" = pv."product_id" JOIN "vendor_branches" AS vb ON vb."vendor_id" = p."vendor_id" AND vb."is_primary" WHERE woi."product_variant_id" = pv."id" AND p."vendor_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "wholesale_order_items" ADD CONSTRAINT "FK_wholesale_order_items_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    // Stock transfers between branches.
    await queryRunner.query(
      `ALTER TYPE "public"."inventory_adjustments_type_enum" ADD VALUE IF NOT EXISTS 'transfer_out'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."inventory_adjustments_type_enum" ADD VALUE IF NOT EXISTS 'transfer_in'`,
    );
  }

  /**
   * Reverting restores the single store-wide stock row only when each variant has at most one row.
   * Transfer enum values cannot be removed from Postgres, so they stay.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "wholesale_order_items" DROP CONSTRAINT "FK_wholesale_order_items_branch"`,
    );
    await queryRunner.query(`ALTER TABLE "wholesale_order_items" DROP COLUMN "branch_id"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP CONSTRAINT "FK_order_items_branch"`);
    await queryRunner.query(`DROP INDEX "IDX_order_items_branch_id"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "branch_id"`);
    await queryRunner.query(
      `ALTER TABLE "stock_reservations" DROP CONSTRAINT "FK_stock_reservations_branch"`,
    );
    await queryRunner.query(`ALTER TABLE "stock_reservations" DROP COLUMN "branch_id"`);
    await queryRunner.query(`DROP INDEX "UQ_inventories_branch_variant"`);
    await queryRunner.query(`DROP INDEX "UQ_inventories_store_variant"`);
    await queryRunner.query(`ALTER TABLE "inventories" DROP CONSTRAINT "FK_inventories_branch"`);
    await queryRunner.query(`ALTER TABLE "inventories" DROP COLUMN "branch_id"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_4f0621d2ad06f42e4ceda1b4d0" ON "inventories" ("product_variant_id")`,
    );
  }
}
