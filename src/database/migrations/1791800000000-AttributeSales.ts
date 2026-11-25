import { MigrationInterface, QueryRunner } from 'typeorm';

/** Who the buyer is for each partner sale and e-commerce order, from the card system. */
export class AttributeSales1791800000000 implements MigrationInterface {
  name = 'AttributeSales1791800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "sale_attributions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "source_type" character varying(32) NOT NULL,
        "source_id" uuid NOT NULL,
        "holder_id" character varying(64),
        "holder_type" character varying(16),
        "school_id" character varying(64),
        "school_name" character varying(255),
        "franchise_id" character varying(64),
        "status" character varying(16) NOT NULL,
        "profile_resolved_at" TIMESTAMP WITH TIME ZONE,
        "attempts" integer NOT NULL DEFAULT 0,
        "last_error" character varying(500),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sale_attributions_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sale_attributions_source" ON "sale_attributions" ("source_type", "source_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "UQ_sale_attributions_source"`);
    await queryRunner.query(`DROP TABLE "sale_attributions"`);
  }
}
