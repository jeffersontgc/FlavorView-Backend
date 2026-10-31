import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDishScanPhotos1793425212000 implements MigrationInterface {
  name = 'CreateDishScanPhotos1793425212000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "public"."dish_scan_photos_ring_enum" AS ENUM('low', 'mid', 'top')
    `);
    await queryRunner.query(`
      CREATE TABLE "dish_scan_photos" (
        "id" SERIAL NOT NULL,
        "scan_id" integer NOT NULL,
        "index" integer NOT NULL,
        "ring" "public"."dish_scan_photos_ring_enum" NOT NULL,
        "uploaded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_dish_scan_photos_scan_id_index" UNIQUE ("scan_id", "index"),
        CONSTRAINT "PK_dish_scan_photos" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "dish_scan_photos"
      ADD CONSTRAINT "FK_dish_scan_photos_scan_id" FOREIGN KEY ("scan_id") REFERENCES "dish_scans"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "dish_scan_photos"`);
    await queryRunner.query(`DROP TYPE "public"."dish_scan_photos_ring_enum"`);
  }
}
