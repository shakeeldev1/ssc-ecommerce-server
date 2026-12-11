import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records when each order line was packed and shipped, so the customer's tracking page can show
 * per-vendor progress with times. Existing lines get no history rows: their earlier packed and
 * shipped times were never recorded, so those steps show a status without a time.
 * Nothing here runs automatically. Apply it with the normal migration run after review.
 */
export class OrderItemFulfillmentHistory1792800000000 implements MigrationInterface {
  name = 'OrderItemFulfillmentHistory1792800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "order_item_fulfillment_history" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "order_item_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "status" character varying(16) NOT NULL,
        "actor_user_id" uuid NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_order_item_fulfillment_history" PRIMARY KEY ("id"),
        CONSTRAINT "FK_order_item_fulfillment_history_item" FOREIGN KEY ("order_item_id")
          REFERENCES "order_items"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_order_item_fulfillment_history_item" ON "order_item_fulfillment_history" ("order_item_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_order_item_fulfillment_history_order" ON "order_item_fulfillment_history" ("order_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "order_item_fulfillment_history"`);
  }
}
