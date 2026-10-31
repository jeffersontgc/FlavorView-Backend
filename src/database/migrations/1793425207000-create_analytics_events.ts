import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAnalyticsEvents1793425207000 implements MigrationInterface {
  name = 'CreateAnalyticsEvents1793425207000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "analytics_events" (
        "id" SERIAL NOT NULL,
        "uuid" uuid NOT NULL,
        "restaurant_id" integer NOT NULL,
        "dish_id" integer,
        "event_type" character varying(50) NOT NULL,
        "session_id" uuid NOT NULL,
        "metadata" jsonb,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_2e7571953f4380d3c206a00c302" UNIQUE ("uuid"),
        CONSTRAINT "PK_analytics_events" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_analytics_events_restaurant_id_created_at" ON "analytics_events" ("restaurant_id", "created_at")
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_analytics_events_dish_id" ON "analytics_events" ("dish_id")
    `);
    await queryRunner.query(`
      ALTER TABLE "analytics_events"
      ADD CONSTRAINT "FK_analytics_events_restaurant_id" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "analytics_events"
      ADD CONSTRAINT "FK_analytics_events_dish_id" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "analytics_events"`);
  }
}
