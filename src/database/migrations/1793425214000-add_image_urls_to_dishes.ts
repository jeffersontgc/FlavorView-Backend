import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The dish photo gallery: `image_urls` in the owner's order. `image_url` stays
 * the main photo (one of them), so every reader of it keeps working. A dish
 * with a photo gets it as its one-photo gallery.
 */
export class AddImageUrlsToDishes1793425214000 implements MigrationInterface {
  name = 'AddImageUrlsToDishes1793425214000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "dishes" ADD "image_urls" text array NOT NULL DEFAULT '{}'`);
    await queryRunner.query(`UPDATE "dishes" SET "image_urls" = ARRAY["image_url"] WHERE "image_url" IS NOT NULL`);
  }

  // The main photo is already in image_url: dropping the gallery loses only the other photos.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "dishes" DROP COLUMN "image_urls"`);
  }
}
