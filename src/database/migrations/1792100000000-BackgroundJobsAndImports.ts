import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Background jobs (scheduled work, imports) and the records of a catalog import.
 * Creates new tables only; nothing existing is changed.
 */
export class BackgroundJobsAndImports1792100000000 implements MigrationInterface {
  name = 'BackgroundJobsAndImports1792100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "background_jobs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "type" varchar(64) NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'queued',
        "payload" jsonb NOT NULL DEFAULT '{}',
        "progress" integer NOT NULL DEFAULT 0,
        "total" integer NOT NULL DEFAULT 0,
        "error" text,
        "created_by_user_id" uuid NOT NULL,
        "vendor_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_background_jobs_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_background_jobs_status_created" ON "background_jobs" ("status", "created_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "catalog_import_rows" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "job_id" uuid NOT NULL,
        "row_number" integer NOT NULL,
        "raw" jsonb NOT NULL,
        "valid" boolean NOT NULL DEFAULT false,
        "errors" jsonb NOT NULL DEFAULT '[]',
        "outcome" varchar(16) NOT NULL DEFAULT 'pending',
        "error_text" text,
        "product_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_catalog_import_rows_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_catalog_import_rows_job" FOREIGN KEY ("job_id")
          REFERENCES "background_jobs"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_catalog_import_rows_job_row" ON "catalog_import_rows" ("job_id", "row_number")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_catalog_import_rows_job_row"`);
    await queryRunner.query(`DROP TABLE "catalog_import_rows"`);
    await queryRunner.query(`DROP INDEX "IDX_background_jobs_status_created"`);
    await queryRunner.query(`DROP TABLE "background_jobs"`);
  }
}
