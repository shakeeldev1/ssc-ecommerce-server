import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Courier companies, shipments of order parts, shipment history, and COD remittances with how each one
 * settles shipments. Statuses are plain text, checked by the application's transition rules.
 */
export class Couriers1791200000000 implements MigrationInterface {
  name = 'Couriers1791200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "courier_companies" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(120) NOT NULL, "code" character varying(32) NOT NULL, "contact_phone" character varying(32), "contact_email" character varying(255), "status" character varying(16) NOT NULL DEFAULT 'active', "notes" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_courier_companies_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_courier_companies_name" ON "courier_companies" ("name")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_courier_companies_code" ON "courier_companies" ("code")`,
    );

    await queryRunner.query(
      `CREATE TABLE "shipments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "shipment_number" character varying(32) NOT NULL, "order_id" uuid NOT NULL, "branch_id" uuid, "courier_id" uuid NOT NULL, "tracking_number" character varying(64), "status" character varying(24) NOT NULL DEFAULT 'booked', "piece_count" integer NOT NULL DEFAULT 1, "weight_kg" numeric(8,2), "cod_amount" numeric(12,2) NOT NULL DEFAULT 0, "cod_received_amount" numeric(12,2) NOT NULL DEFAULT 0, "booked_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "delivered_at" TIMESTAMP WITH TIME ZONE, "created_by_user_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_shipments_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_shipments_number" ON "shipments" ("shipment_number")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_shipments_order_id" ON "shipments" ("order_id")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_shipments_courier_id" ON "shipments" ("courier_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "shipments" ADD CONSTRAINT "FK_shipments_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "shipments" ADD CONSTRAINT "FK_shipments_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "shipments" ADD CONSTRAINT "FK_shipments_courier" FOREIGN KEY ("courier_id") REFERENCES "courier_companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "shipment_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "shipment_id" uuid NOT NULL, "status" character varying(24) NOT NULL, "note" text, "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "recorded_by_user_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_shipment_events_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_shipment_events_shipment_id" ON "shipment_events" ("shipment_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "shipment_events" ADD CONSTRAINT "FK_shipment_events_shipment" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "cod_remittances" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "courier_id" uuid NOT NULL, "amount" numeric(12,2) NOT NULL, "reference" character varying(120), "remitted_at" TIMESTAMP WITH TIME ZONE NOT NULL, "recorded_by_user_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_cod_remittances_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cod_remittances_courier_id" ON "cod_remittances" ("courier_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "cod_remittances" ADD CONSTRAINT "FK_cod_remittances_courier" FOREIGN KEY ("courier_id") REFERENCES "courier_companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "cod_remittance_allocations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "remittance_id" uuid NOT NULL, "shipment_id" uuid NOT NULL, "amount" numeric(12,2) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_cod_remittance_allocations_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cod_remittance_allocations_remittance_id" ON "cod_remittance_allocations" ("remittance_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cod_remittance_allocations_shipment_id" ON "cod_remittance_allocations" ("shipment_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "cod_remittance_allocations" ADD CONSTRAINT "FK_cod_remittance_allocations_remittance" FOREIGN KEY ("remittance_id") REFERENCES "cod_remittances"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cod_remittance_allocations" ADD CONSTRAINT "FK_cod_remittance_allocations_shipment" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "cod_remittance_allocations"`);
    await queryRunner.query(`DROP TABLE "cod_remittances"`);
    await queryRunner.query(`DROP TABLE "shipment_events"`);
    await queryRunner.query(`DROP TABLE "shipments"`);
    await queryRunner.query(`DROP TABLE "courier_companies"`);
  }
}
