import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 2 of the commission design: agreements (versioned), splits, the append-only ledger,
 * and the agreement columns on partner transactions. Every partner gets version 1 from its
 * existing commission_percent so current behaviour is kept.
 */
export class CommissionEngine1791900000000 implements MigrationInterface {
  name = 'CommissionEngine1791900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "commission_agreements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "subject_type" character varying(16) NOT NULL, "subject_id" uuid NOT NULL, "total_type" character varying(16) NOT NULL, "total_value" numeric(12,4) NOT NULL, "version" integer NOT NULL, "valid_from" TIMESTAMP WITH TIME ZONE NOT NULL, "valid_to" TIMESTAMP WITH TIME ZONE, "reason" text NOT NULL, "created_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_commission_agreements_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_commission_agreements_subject_version" ON "commission_agreements" ("subject_type", "subject_id", "version")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_commission_agreements_open" ON "commission_agreements" ("subject_type", "subject_id") WHERE "valid_to" IS NULL`,
    );

    await queryRunner.query(
      `CREATE TABLE "commission_agreement_splits" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "agreement_id" uuid NOT NULL, "beneficiary_type" character varying(16) NOT NULL, "beneficiary_id" character varying(64), "value_type" character varying(16) NOT NULL, "value" numeric(12,4) NOT NULL, CONSTRAINT "PK_commission_agreement_splits_id" PRIMARY KEY ("id"), CONSTRAINT "FK_commission_agreement_splits_agreement" FOREIGN KEY ("agreement_id") REFERENCES "commission_agreements"("id") ON DELETE CASCADE)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_commission_agreement_splits_agreement" ON "commission_agreement_splits" ("agreement_id")`,
    );

    await queryRunner.query(
      `CREATE TABLE "commission_ledger_lines" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "source_type" character varying(32) NOT NULL, "source_id" uuid NOT NULL, "subject_type" character varying(16), "subject_id" uuid, "beneficiary_type" character varying(16) NOT NULL, "beneficiary_id" character varying(64), "agreement_id" uuid, "agreement_version" integer, "rate_type" character varying(16), "rate_value" numeric(12,4), "base_amount" numeric(12,2) NOT NULL, "amount" numeric(12,2) NOT NULL, "reversal_of_id" uuid, "status" character varying(16) NOT NULL DEFAULT 'accrued', "idempotency_key" character varying(160) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_commission_ledger_lines_id" PRIMARY KEY ("id"), CONSTRAINT "UQ_commission_ledger_lines_idempotency_key" UNIQUE ("idempotency_key"), CONSTRAINT "FK_commission_ledger_lines_reversal" FOREIGN KEY ("reversal_of_id") REFERENCES "commission_ledger_lines"("id") ON DELETE RESTRICT, CONSTRAINT "FK_commission_ledger_lines_agreement" FOREIGN KEY ("agreement_id") REFERENCES "commission_agreements"("id") ON DELETE SET NULL)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_commission_ledger_lines_source" ON "commission_ledger_lines" ("source_type", "source_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_commission_ledger_lines_beneficiary" ON "commission_ledger_lines" ("beneficiary_type", "beneficiary_id", "status")`,
    );

    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD "commission_agreement_id" uuid, ADD "commission_agreement_version" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" ADD CONSTRAINT "FK_partner_transactions_commission_agreement" FOREIGN KEY ("commission_agreement_id") REFERENCES "commission_agreements"("id") ON DELETE SET NULL`,
    );

    // Version 1 for every partner, taken from the existing percentage column.
    await queryRunner.query(
      `INSERT INTO "commission_agreements" ("subject_type", "subject_id", "total_type", "total_value", "version", "valid_from", "reason", "created_by") SELECT 'partner', p.id, 'percent', COALESCE(p.commission_percent, 0), 1, now(), 'Migrated from partners.commission_percent', NULL FROM "partners" p WHERE NOT EXISTS (SELECT 1 FROM "commission_agreements" a WHERE a.subject_type = 'partner' AND a.subject_id = p.id AND a.valid_to IS NULL)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" DROP CONSTRAINT "FK_partner_transactions_commission_agreement"`,
    );
    await queryRunner.query(
      `ALTER TABLE "partner_transactions" DROP COLUMN "commission_agreement_version", DROP COLUMN "commission_agreement_id"`,
    );
    await queryRunner.query(`DROP INDEX "IDX_commission_ledger_lines_beneficiary"`);
    await queryRunner.query(`DROP INDEX "IDX_commission_ledger_lines_source"`);
    await queryRunner.query(`DROP TABLE "commission_ledger_lines"`);
    await queryRunner.query(`DROP INDEX "IDX_commission_agreement_splits_agreement"`);
    await queryRunner.query(`DROP TABLE "commission_agreement_splits"`);
    await queryRunner.query(`DROP INDEX "UQ_commission_agreements_open"`);
    await queryRunner.query(`DROP INDEX "UQ_commission_agreements_subject_version"`);
    await queryRunner.query(`DROP TABLE "commission_agreements"`);
  }
}
