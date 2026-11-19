import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Support tickets: requests for help and complaints from every kind of user, with replies and internal
 * notes, ticket numbers, priority, status and assignment to the support team.
 */
export class SupportTickets1790990000000 implements MigrationInterface {
  name = 'SupportTickets1790990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "support_tickets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ticket_number" character varying(32) NOT NULL, "requester_user_id" uuid, "category" character varying(40) NOT NULL, "priority" character varying(16) NOT NULL, "status" character varying(24) NOT NULL, "subject" character varying(160) NOT NULL, "description" text NOT NULL, "assigned_to_user_id" uuid, "resolved_at" TIMESTAMP WITH TIME ZONE, "last_activity_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_support_tickets_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_support_tickets_number" ON "support_tickets" ("ticket_number")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_support_tickets_status" ON "support_tickets" ("status")`);
    await queryRunner.query(
      `ALTER TABLE "support_tickets" ADD CONSTRAINT "FK_support_tickets_requester" FOREIGN KEY ("requester_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_tickets" ADD CONSTRAINT "FK_support_tickets_assignee" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "support_ticket_comments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ticket_id" uuid NOT NULL, "author_user_id" uuid, "body" text NOT NULL, "is_internal" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_support_ticket_comments_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_support_ticket_comments_ticket_id" ON "support_ticket_comments" ("ticket_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_ticket_comments" ADD CONSTRAINT "FK_support_ticket_comments_ticket_id" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_ticket_comments" ADD CONSTRAINT "FK_support_ticket_comments_author" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "support_ticket_comments"`);
    await queryRunner.query(`DROP TABLE "support_tickets"`);
  }
}
