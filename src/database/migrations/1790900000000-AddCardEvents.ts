import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Card status events from the card system:
 *  - processed_card_events: one row per applied event ID (duplicate protection).
 *  - card_status_corrections: audit trail of statuses SSC changed on the card
 *    system's word (pushed events and the daily reconciliation).
 * Additive only: two new tables, no existing data touched.
 */
export class AddCardEvents1790900000000 implements MigrationInterface {
  name = 'AddCardEvents1790900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "processed_card_events" ("event_id" character varying(64) NOT NULL, "event_type" character varying(40) NOT NULL, "card_number" character varying(32) NOT NULL, "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_processed_card_events" PRIMARY KEY ("event_id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "card_status_corrections" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "card_number" character varying(32) NOT NULL, "old_status" character varying(20) NOT NULL, "new_status" character varying(20) NOT NULL, "source" character varying(24) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_card_status_corrections" PRIMARY KEY ("id"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "card_status_corrections"`);
    await queryRunner.query(`DROP TABLE "processed_card_events"`);
  }
}
