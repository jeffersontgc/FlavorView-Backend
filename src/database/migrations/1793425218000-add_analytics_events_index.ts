import { MigrationInterface, QueryRunner } from 'typeorm';

// Featured dishes count one event type over a recent window of a restaurant.
export class AddAnalyticsEventsIndex1793425218000 implements MigrationInterface {
  name = 'AddAnalyticsEventsIndex1793425218000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_analytics_events_restaurant_type_created" ON "analytics_events" ("restaurant_id", "event_type", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_analytics_events_restaurant_type_created"`,
    );
  }
}
