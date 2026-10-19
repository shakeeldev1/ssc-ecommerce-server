import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds card metadata to orders: the card number, expiry date, and holder name. */
export class OrderCardMetadata1790000000000 implements MigrationInterface {
  name = 'OrderCardMetadata1790000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" ADD "smart_card_number" character varying(64)`);
    await queryRunner.query(`ALTER TABLE "orders" ADD "card_expires_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "orders" ADD "card_holder_name" character varying(128)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "card_holder_name"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "card_expires_at"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "smart_card_number"`);
  }
}
