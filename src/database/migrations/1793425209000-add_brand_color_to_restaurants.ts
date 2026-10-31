import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBrandColorToRestaurants1793425209000 implements MigrationInterface {
  name = 'AddBrandColorToRestaurants1793425209000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "restaurants" ADD "brand_color" character varying(7)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "restaurants" DROP COLUMN "brand_color"`);
  }
}
