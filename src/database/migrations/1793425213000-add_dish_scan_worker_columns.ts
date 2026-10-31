import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDishScanWorkerColumns1793425213000 implements MigrationInterface {
  name = 'AddDishScanWorkerColumns1793425213000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "dish_scans"
      ADD "processing_started_at" TIMESTAMP WITH TIME ZONE,
      ADD "provider_progress" smallint
    `);
    // The worker's claim query: due scans of the steps it runs.
    await queryRunner.query(`
      CREATE INDEX "IDX_dish_scans_worker_due" ON "dish_scans" ("next_attempt_at")
      WHERE "status" IN ('queued', 'processing', 'optimizing') AND "deleted_at" IS NULL
    `);
    // The KIRI webhook finds the scan by its job id.
    await queryRunner.query(`
      CREATE INDEX "IDX_dish_scans_provider_job_id" ON "dish_scans" ("provider_job_id")
      WHERE "provider_job_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_dish_scans_provider_job_id"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_dish_scans_worker_due"`);
    await queryRunner.query(`
      ALTER TABLE "dish_scans"
      DROP COLUMN "provider_progress",
      DROP COLUMN "processing_started_at"
    `);
  }
}
