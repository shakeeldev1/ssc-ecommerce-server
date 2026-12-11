import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Email notifications go through an outbox.
 * - notification_outbox: one row per email. dedupe_key is unique, so a retry or double-click cannot
 *   queue the same event twice. status moves pending -> sent, or pending -> failed after the attempt limit.
 * Recipients, plain-text bodies and HTML bodies are stored because a failed send is retried later. Nothing here runs
 * automatically. Apply it with the normal migration run after review.
 */
export class NotificationsEmail1792700000000 implements MigrationInterface {
  name = 'NotificationsEmail1792700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE notification_outbox (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        dedupe_key varchar(200) NOT NULL,
        recipient varchar(320) NOT NULL,
        event varchar(64) NOT NULL,
        subject varchar(200) NOT NULL,
        body text NOT NULL,
        html text NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'pending',
        attempts integer NOT NULL DEFAULT 0,
        last_error varchar(200),
        created_at timestamptz NOT NULL DEFAULT now(),
        sent_at timestamptz
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_notification_outbox_dedupe_key" ON notification_outbox (dedupe_key)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notification_outbox_status_created" ON notification_outbox (status, created_at)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_notification_outbox_status_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_notification_outbox_dedupe_key"`);
    await queryRunner.query(`DROP TABLE IF EXISTS notification_outbox`);
  }
}
