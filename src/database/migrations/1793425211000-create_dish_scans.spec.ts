import type { QueryRunner } from 'typeorm';
import {
  ACTIVE_DISH_SCAN_STATUSES,
  DishScanStatus,
} from '../../utils/enums/dish-scans.js';
import { AddBrandColorToRestaurants1793425209000 } from './1793425209000-add_brand_color_to_restaurants.js';
import { CreateDishScans1793425211000 } from './1793425211000-create_dish_scans.js';
import { CreateDishScanPhotos1793425212000 } from './1793425212000-create_dish_scan_photos.js';
import { AddDishScanWorkerColumns1793425213000 } from './1793425213000-add_dish_scan_worker_columns.js';

const buildQueryRunner = () => {
  const query = vi.fn(async (_sql: string) => undefined);
  return { query, queryRunner: { query } as unknown as QueryRunner };
};

// Whitespace-insensitive: the migrations format their SQL over several lines.
const sqlOf = (query: ReturnType<typeof buildQueryRunner>['query']): string =>
  query.mock.calls
    .map(([statement]) => String(statement).replace(/\s+/g, ' ').trim())
    .join('\n');

describe('CreateDishScans migration', () => {
  it('creates the status enum with every lifecycle status', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new CreateDishScans1793425211000().up(queryRunner);

    const statuses = Object.values(DishScanStatus)
      .map((status) => `'${status}'`)
      .join(', ');
    expect(sqlOf(query)).toContain(
      `CREATE TYPE "public"."dish_scans_status_enum" AS ENUM( ${statuses} )`,
    );
  });

  it('creates the table with its defaults and both cascading foreign keys', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new CreateDishScans1793425211000().up(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain(
      `"status" "public"."dish_scans_status_enum" NOT NULL DEFAULT 'capturing'`,
    );
    expect(sql).toContain(`"photos_count" integer NOT NULL DEFAULT '0'`);
    expect(sql).toContain(
      `"plate_diameter_cm" numeric(4, 1) NOT NULL DEFAULT '27'`,
    );
    expect(sql).toContain(`"attempts" integer NOT NULL DEFAULT '0'`);
    expect(sql).toContain('CONSTRAINT "UQ_dish_scans_uuid" UNIQUE ("uuid")');
    expect(sql).toContain(
      'FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE CASCADE',
    );
    expect(sql).toContain(
      'FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE',
    );
  });

  it('allows one live scan per dish in an active status (partial unique index)', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new CreateDishScans1793425211000().up(queryRunner);

    const activeStatuses = ACTIVE_DISH_SCAN_STATUSES.map(
      (status) => `'${status}'`,
    ).join(', ');
    expect(sqlOf(query)).toContain(
      `CREATE UNIQUE INDEX "UQ_dish_scans_dish_id_active" ON "dish_scans" ("dish_id") WHERE "status" IN (${activeStatuses}) AND "deleted_at" IS NULL`,
    );
  });

  it('drops the table before its enum', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new CreateDishScans1793425211000().down(queryRunner);

    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'DROP TABLE "dish_scans"',
      'DROP TYPE "public"."dish_scans_status_enum"',
    ]);
  });
});

describe('CreateDishScanPhotos migration', () => {
  it('keeps one row per scan and index, removed with its scan', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new CreateDishScanPhotos1793425212000().up(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain(
      `CREATE TYPE "public"."dish_scan_photos_ring_enum" AS ENUM('low', 'mid', 'top')`,
    );
    expect(sql).toContain(
      'CONSTRAINT "UQ_dish_scan_photos_scan_id_index" UNIQUE ("scan_id", "index")',
    );
    expect(sql).toContain(
      'FOREIGN KEY ("scan_id") REFERENCES "dish_scans"("id") ON DELETE CASCADE',
    );
  });

  it('reverts the table and its enum', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new CreateDishScanPhotos1793425212000().down(queryRunner);

    expect(sqlOf(query)).toBe(
      'DROP TABLE "dish_scan_photos"\nDROP TYPE "public"."dish_scan_photos_ring_enum"',
    );
  });
});

describe('AddDishScanWorkerColumns migration', () => {
  it('adds the processing columns and the indexes of the claim and the webhook', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddDishScanWorkerColumns1793425213000().up(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain(
      'ADD "processing_started_at" TIMESTAMP WITH TIME ZONE, ADD "provider_progress" smallint',
    );
    expect(sql).toContain(
      `CREATE INDEX "IDX_dish_scans_worker_due" ON "dish_scans" ("next_attempt_at") WHERE "status" IN ('queued', 'processing', 'optimizing') AND "deleted_at" IS NULL`,
    );
    expect(sql).toContain(
      `CREATE INDEX "IDX_dish_scans_provider_job_id" ON "dish_scans" ("provider_job_id") WHERE "provider_job_id" IS NOT NULL`,
    );
  });

  it('reverts the indexes and the columns', async () => {
    const { query, queryRunner } = buildQueryRunner();

    await new AddDishScanWorkerColumns1793425213000().down(queryRunner);

    const sql = sqlOf(query);
    expect(sql).toContain(
      'DROP INDEX "public"."IDX_dish_scans_provider_job_id"',
    );
    expect(sql).toContain('DROP INDEX "public"."IDX_dish_scans_worker_due"');
    expect(sql).toContain(
      'DROP COLUMN "provider_progress", DROP COLUMN "processing_started_at"',
    );
  });
});

describe('AddBrandColorToRestaurants migration', () => {
  it('adds a nullable #RRGGBB column and drops it on revert', async () => {
    const up = buildQueryRunner();
    const down = buildQueryRunner();

    await new AddBrandColorToRestaurants1793425209000().up(up.queryRunner);
    await new AddBrandColorToRestaurants1793425209000().down(down.queryRunner);

    expect(sqlOf(up.query)).toBe(
      'ALTER TABLE "restaurants" ADD "brand_color" character varying(7)',
    );
    expect(sqlOf(down.query)).toBe(
      'ALTER TABLE "restaurants" DROP COLUMN "brand_color"',
    );
  });
});
