import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDishOptionItems1793425206000 implements MigrationInterface {
  name = 'CreateDishOptionItems1793425206000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "dish_option_items" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "dish_option_id" integer NOT NULL,
        "name" character varying(150) NOT NULL,
        "additional_price" numeric(12, 2) NOT NULL DEFAULT '0',
        "sort_order" integer NOT NULL DEFAULT '0',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_561e50b71ac1a5890215a731f91" UNIQUE ("uuid"),
        CONSTRAINT "CHK_dish_option_items_additional_price" CHECK ("additional_price" >= 0),
        CONSTRAINT "PK_dish_option_items" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_dish_option_items_dish_option_id" ON "dish_option_items" ("dish_option_id")
    `);
    await queryRunner.query(`
      ALTER TABLE "dish_option_items"
      ADD CONSTRAINT "FK_dish_option_items_dish_option_id" FOREIGN KEY ("dish_option_id") REFERENCES "dish_options"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "dish_option_items"`);
  }
}
