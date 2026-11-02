import { MigrationInterface, QueryRunner } from 'typeorm';

// Lucide icon name of a category; null when the owner picked none.
export class AddIconToCategories1793425217000 implements MigrationInterface {
  name = 'AddIconToCategories1793425217000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "categories" ADD "icon" character varying(40)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "categories" DROP COLUMN "icon"`);
  }
}
