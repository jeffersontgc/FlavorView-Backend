import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { DISH_SCAN_FAILURE_REASONS } from '../utils/constants.js';
import {
  ACTIVE_DISH_SCAN_STATUSES,
  DishScanStatus,
} from '../utils/enums/dish-scans.js';

// Which dishes lose their scans: one dish, or every dish of a category.
export type DishScanOwnerFilter =
  | { dishId: number }
  | { categoryId: number };

interface DiscardedScanRow {
  id: number;
  uuid: string;
}

export interface LatestDishScanRow {
  scanUuid: string;
  status: DishScanStatus;
  providerProgress: number | null;
  processingStartedAt: Date | null;
  createdAt: Date;
  dishUuid: string;
  dishName: string;
  categoryUuid: string;
}

/**
 * Read queries over the scans of a restaurant that need more than a find.
 */
@Injectable()
export class DishScansRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * The newest scan of each live dish of the restaurant, kept only when its
   * status is one of `statuses`; newest first. One query: DISTINCT ON picks
   * the latest scan per dish, so an old `ready` scan behind a newer applied
   * one is not reported.
   */
  findLatestPerDish(
    restaurantId: number,
    statuses: readonly DishScanStatus[],
    limit: number,
  ): Promise<LatestDishScanRow[]> {
    return this.dataSource.query<LatestDishScanRow[]>(
      `
      SELECT * FROM (
        SELECT DISTINCT ON (s."dish_id")
          s."uuid" AS "scanUuid",
          s."status" AS "status",
          s."provider_progress" AS "providerProgress",
          s."processing_started_at" AS "processingStartedAt",
          s."created_at" AS "createdAt",
          d."uuid" AS "dishUuid",
          d."name" AS "dishName",
          c."uuid" AS "categoryUuid"
        FROM "dish_scans" s
        JOIN "dishes" d ON d."id" = s."dish_id" AND d."deleted_at" IS NULL
        JOIN "categories" c ON c."id" = d."category_id" AND c."deleted_at" IS NULL
        WHERE s."restaurant_id" = $1 AND s."deleted_at" IS NULL
        ORDER BY s."dish_id", s."created_at" DESC, s."id" DESC
      ) latest
      WHERE latest."status" = ANY($2::"dish_scans_status_enum"[])
      ORDER BY latest."createdAt" DESC
      LIMIT $3
      `,
      [restaurantId, statuses, limit],
    );
  }

  /**
   * In the caller's transaction: every non-terminal scan of the dish (or of
   * the category's dishes) becomes `discarded` and loses its photo rows.
   * Scans already sent to the provider are discarded too; the worker's
   * status-guarded writes then refuse them. Returns the uuids, so the caller
   * deletes their files once the transaction committed.
   */
  async discardActiveScans(
    manager: EntityManager,
    filter: DishScanOwnerFilter,
  ): Promise<string[]> {
    const dishCondition =
      'dishId' in filter
        ? `"dish_id" = $1`
        : `"dish_id" IN (SELECT "id" FROM "dishes" WHERE "category_id" = $1)`;
    const [rows] = await manager.query<[DiscardedScanRow[], number]>(
      `
      UPDATE "dish_scans"
      SET "status" = $2, "photos_count" = 0, "failure_reason" = $4,
        "locked_until" = NULL, "next_attempt_at" = NULL, "updated_at" = now()
      WHERE ${dishCondition}
        AND "status" = ANY($3::"dish_scans_status_enum"[])
        AND "deleted_at" IS NULL
      RETURNING "id", "uuid"
      `,
      [
        'dishId' in filter ? filter.dishId : filter.categoryId,
        DishScanStatus.DISCARDED,
        ACTIVE_DISH_SCAN_STATUSES,
        DISH_SCAN_FAILURE_REASONS.DISH_DELETED,
      ],
    );
    if (rows.length === 0) return [];
    await manager.query(
      `DELETE FROM "dish_scan_photos" WHERE "scan_id" = ANY($1::int[])`,
      [rows.map((row) => row.id)],
    );
    return rows.map((row) => row.uuid);
  }
}
