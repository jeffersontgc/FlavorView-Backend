import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDishes1793425204000 implements MigrationInterface {
  name = 'CreateDishes1793425204000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "dishes" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "category_id" integer NOT NULL,
        "name" character varying(150) NOT NULL,
        "slug" character varying(160) NOT NULL,
        "description" text,
        "price" numeric(12, 2) NOT NULL,
        "image_url" character varying(2048),
        "model_glb_url" character varying(2048),
        "model_usdz_url" character varying(2048),
        "is_available" boolean NOT NULL DEFAULT true,
        "sort_order" integer NOT NULL DEFAULT '0',
        "ar_slot_consumed_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "UQ_2e8d885738a1f99b21e45ebc8a2" UNIQUE ("uuid"),
        CONSTRAINT "PK_dishes" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_dishes_category_id_slug" ON "dishes" ("category_id", "slug")
      WHERE "deleted_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_dishes_category_id" ON "dishes" ("category_id")
    `);
    await queryRunner.query(`
      ALTER TABLE "dishes"
      ADD CONSTRAINT "FK_dishes_category_id" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "dishes"`);
  }
}
