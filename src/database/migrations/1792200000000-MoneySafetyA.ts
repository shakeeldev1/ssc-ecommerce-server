import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase A of docs/money-safety-plan.md.
 *
 * - order_items.paid_amount: what the customer paid for each line (its pro-rata share of the order
 *   total, which already includes discounts and tax). Backfilled per order; the last line takes the
 *   rounding so the lines add up to the order total exactly.
 * - money_approvals: two-person approval for refunds (and later settlements and payouts).
 * - refunds: extended in place so existing rows are kept. Existing rows were never paid, so they
 *   start as 'requested' and show in the refund queue.
 * - return_request_items: the items and quantities on each return request.
 */
export class MoneySafetyA1792200000000 implements MigrationInterface {
  name = 'MoneySafetyA1792200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [itemTable, orderTable] of [
      ['order_items', 'orders'],
      ['wholesale_order_items', 'wholesale_orders'],
    ]) {
      await queryRunner.query(`ALTER TABLE "${itemTable}" ADD "paid_amount" numeric(12,2)`);
      await queryRunner.query(`
        WITH ranked AS (
          SELECT oi.id, oi.order_id, oi.line_total, o.total_amount,
                 SUM(oi.line_total) OVER (PARTITION BY oi.order_id) AS sum_lt,
                 ROW_NUMBER() OVER (PARTITION BY oi.order_id ORDER BY oi.id) AS rn,
                 COUNT(*) OVER (PARTITION BY oi.order_id) AS cnt
            FROM "${itemTable}" oi
            JOIN "${orderTable}" o ON o.id = oi.order_id
        ),
        calc AS (
          SELECT id, order_id, rn, cnt, total_amount,
                 CASE WHEN sum_lt > 0 THEN ROUND(total_amount * line_total / sum_lt, 2) ELSE 0 END AS share
            FROM ranked
        ),
        fixed AS (
          SELECT c.id,
                 CASE WHEN c.rn < c.cnt THEN c.share
                      ELSE ROUND(c.total_amount - COALESCE(
                             (SELECT SUM(c2.share) FROM calc c2
                               WHERE c2.order_id = c.order_id AND c2.rn < c.cnt), 0), 2)
                 END AS paid
            FROM calc c
        )
        UPDATE "${itemTable}" oi SET paid_amount = f.paid FROM fixed f WHERE f.id = oi.id
      `);
    }

    await queryRunner.query(`
      CREATE TABLE "money_approvals" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "entity_type" varchar(24) NOT NULL,
        "entity_id" uuid NOT NULL,
        "amount" numeric(12,2) NOT NULL,
        "requires_second" boolean NOT NULL DEFAULT false,
        "requested_by" uuid,
        "first_approved_by" uuid,
        "first_approved_at" timestamptz,
        "second_approved_by" uuid,
        "second_approved_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_money_approvals_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_money_approvals_entity" ON "money_approvals" ("entity_type", "entity_id")`,
    );

    await queryRunner.query(`ALTER TABLE "refunds" ALTER COLUMN "return_request_id" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "order_item_id" uuid`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "source" varchar(24) NOT NULL DEFAULT 'return'`);
    await queryRunner.query(
      `ALTER TABLE "refunds" ADD "status" varchar(16) NOT NULL DEFAULT 'requested'`,
    );
    await queryRunner.query(
      `ALTER TABLE "refunds" ADD "method" varchar(24) NOT NULL DEFAULT 'bank_transfer'`,
    );
    await queryRunner.query(`ALTER TABLE "refunds" ADD "reference" varchar(128)`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "proof_url" varchar(500)`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "decided_by" uuid`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "decided_at" timestamptz`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "paid_by" uuid`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "paid_at" timestamptz`);
    await queryRunner.query(`ALTER TABLE "refunds" ADD "rejection_reason" text`);
    await queryRunner.query(
      `ALTER TABLE "refunds" ADD "updated_at" timestamptz NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_refunds_order_status" ON "refunds" ("order_id", "status")`);
    await queryRunner.query(`CREATE INDEX "IDX_refunds_status" ON "refunds" ("status")`);

    // Refunds that already exist have no approval row yet. They get one with no requester (no restriction).
    await queryRunner.query(`
      INSERT INTO "money_approvals" ("entity_type", "entity_id", "amount", "requires_second", "requested_by")
      SELECT 'refund', r.id, r.amount, r.amount > 50000, NULL FROM "refunds" r WHERE r.status = 'requested'
    `);

    await queryRunner.query(`
      CREATE TABLE "return_request_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "return_request_id" uuid NOT NULL,
        "order_item_id" uuid NOT NULL,
        "quantity" int NOT NULL,
        "reason" text NOT NULL DEFAULT '',
        "restock" boolean,
        "refund_amount" numeric(12,2),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_return_request_items_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_return_request_items_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "FK_return_request_items_request" FOREIGN KEY ("return_request_id")
          REFERENCES "return_requests"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_return_request_items_request_line" ON "return_request_items" ("return_request_id", "order_item_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_return_request_items_order_item" ON "return_request_items" ("order_item_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "return_request_items"`);
    await queryRunner.query(`DROP INDEX "IDX_refunds_status"`);
    await queryRunner.query(`DROP INDEX "IDX_refunds_order_status"`);
    for (const column of [
      'updated_at',
      'rejection_reason',
      'paid_at',
      'paid_by',
      'decided_at',
      'decided_by',
      'proof_url',
      'reference',
      'method',
      'status',
      'source',
      'order_item_id',
    ]) {
      await queryRunner.query(`ALTER TABLE "refunds" DROP COLUMN "${column}"`);
    }
    await queryRunner.query(`DELETE FROM "refunds" WHERE "return_request_id" IS NULL`);
    await queryRunner.query(`ALTER TABLE "refunds" ALTER COLUMN "return_request_id" SET NOT NULL`);
    await queryRunner.query(`DROP TABLE "money_approvals"`);
    await queryRunner.query(`ALTER TABLE "wholesale_order_items" DROP COLUMN "paid_amount"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "paid_amount"`);
  }
}
