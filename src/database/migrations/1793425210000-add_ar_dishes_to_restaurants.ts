import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddArDishesToRestaurants1793425210000 implements MigrationInterface {
  name = 'AddArDishesToRestaurants1793425210000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurants" ADD "ar_dishes_active" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "restaurants" ADD "ar_dishes_limit" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(`ALTER TABLE "dishes" ADD "ar_slot_consumed_at" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "dishes" DROP COLUMN "ar_slot_consumed_at"`);
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "ar_dishes_limit"`);
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "ar_dishes_active"`);
  }
}
