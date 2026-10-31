import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDishOptions1793425205000 implements MigrationInterface {
  name = 'CreateDishOptions1793425205000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "dish_options" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "dish_id" integer NOT NULL,
        "name" character varying(150) NOT NULL,
        "is_required" boolean NOT NULL DEFAULT false,
        "min_selections" integer NOT NULL DEFAULT '0',
        "max_selections" integer NOT NULL DEFAULT '1',
        "sort_order" integer NOT NULL DEFAULT '0',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_d8cc1470ce7793d25975afd5bbd" UNIQUE ("uuid"),
        CONSTRAINT "CHK_dish_options_selections" CHECK (
          "min_selections" >= 0
          AND "max_selections" >= "min_selections"
        ),
        CONSTRAINT "PK_dish_options" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_dish_options_dish_id" ON "dish_options" ("dish_id")
    `);
    await queryRunner.query(`
      ALTER TABLE "dish_options"
      ADD CONSTRAINT "FK_dish_options_dish_id" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "dish_options"`);
  }
}
