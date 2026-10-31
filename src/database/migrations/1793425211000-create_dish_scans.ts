import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDishScans1793425211000 implements MigrationInterface {
  name = 'CreateDishScans1793425211000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "public"."dish_scans_status_enum" AS ENUM(
        'capturing', 'uploading', 'queued', 'processing', 'optimizing',
        'ready', 'failed', 'applied', 'discarded'
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "dish_scans" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "dish_id" integer NOT NULL,
        "restaurant_id" integer NOT NULL,
        "status" "public"."dish_scans_status_enum" NOT NULL DEFAULT 'capturing',
        "provider" character varying(50) NOT NULL DEFAULT 'kiri',
        "provider_job_id" character varying(255),
        "photos_count" integer NOT NULL DEFAULT '0',
        "coverage" numeric(5, 2) NOT NULL DEFAULT '0',
        "plate_diameter_cm" numeric(4, 1) NOT NULL DEFAULT '27',
        "glb_key" character varying(2048),
        "usdz_key" character varying(2048),
        "size_bytes" integer,
        "failure_reason" text,
        "attempts" integer NOT NULL DEFAULT '0',
        "next_attempt_at" TIMESTAMP WITH TIME ZONE,
        "locked_until" TIMESTAMP WITH TIME ZONE,
        "submitted_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "UQ_dish_scans_uuid" UNIQUE ("uuid"),
        CONSTRAINT "PK_dish_scans" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_dish_scans_dish_id" ON "dish_scans" ("dish_id")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_dish_scans_restaurant_id" ON "dish_scans" ("restaurant_id")`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_dish_scans_dish_id_active" ON "dish_scans" ("dish_id")
      WHERE "status" IN ('capturing', 'uploading', 'queued', 'processing', 'optimizing')
        AND "deleted_at" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "dish_scans"
      ADD CONSTRAINT "FK_dish_scans_dish_id" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "dish_scans"
      ADD CONSTRAINT "FK_dish_scans_restaurant_id" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "dish_scans"`);
    await queryRunner.query(`DROP TYPE "public"."dish_scans_status_enum"`);
  }
}
