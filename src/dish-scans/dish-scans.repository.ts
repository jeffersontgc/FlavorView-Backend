import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { DishScanStatus } from '../utils/enums/dish-scans.js';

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
}
