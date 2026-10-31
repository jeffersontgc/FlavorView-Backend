import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, type UpdateResult } from 'typeorm';
import { runInTransaction } from '../../database/utils/run-in-transaction.js';
import { Dish } from '../../dishes/entity/dishes.entity.js';
import { DISH_SCAN_WORKER } from '../../utils/constants.js';
import {
  DishScanStatus,
  WORKER_DISH_SCAN_STATUSES,
} from '../../utils/enums/dish-scans.js';
import { DishScanPhoto } from '../dish-scan-photos.entity.js';
import { DishScan } from '../dish-scans.entity.js';

export interface ReadyModel {
  glbKey: string;
  usdzKey: string;
  sizeBytes: number;
}

// Fields cleared whenever a scan leaves the worker's hands.
const RELEASED = { lockedUntil: null, nextAttemptAt: null } as const;

const wasUpdated = (result: UpdateResult): boolean =>
  (result.affected ?? 0) > 0;

/**
 * Queries of the Postgres-backed scan queue. Every transition is guarded by
 * the status it expects, so a stale worker (lock expired, scan taken by
 * another process) cannot overwrite a newer state: it gets `false`.
 */
@Injectable()
export class DishScanQueueRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Locks up to `limit` due scans for this worker and returns them. SKIP
   * LOCKED lets several API processes claim at once without waiting on, or
   * taking, each other's rows. A job already created is only claimed by a
   * worker running the same provider (a fake job id means nothing to KIRI).
   */
  async claimDueScans(
    limit: number,
    providerName: string,
  ): Promise<DishScan[]> {
    const [rows] = await this.dataSource.query<[Array<{ id: number }>, number]>(
      `
      UPDATE "dish_scans"
      SET "locked_until" = now() + make_interval(secs => $1)
      WHERE "id" IN (
        SELECT "id" FROM "dish_scans"
        WHERE "status" = ANY($2::"dish_scans_status_enum"[])
          AND "deleted_at" IS NULL
          AND ("next_attempt_at" IS NULL OR "next_attempt_at" <= now())
          AND ("locked_until" IS NULL OR "locked_until" < now())
          AND ("status" = $4 OR "provider" = $5)
        ORDER BY "next_attempt_at" NULLS FIRST
        FOR UPDATE SKIP LOCKED
        LIMIT $3
      )
      RETURNING "id"
      `,
      [
        DISH_SCAN_WORKER.LOCK_SECONDS,
        WORKER_DISH_SCAN_STATUSES,
        limit,
        DishScanStatus.QUEUED,
        providerName,
      ],
    );
    if (rows.length === 0) return [];
    return this.dataSource.getRepository(DishScan).findBy({
      id: In(rows.map((row) => row.id)),
    });
  }

  // Before a long step (upload, download, optimize): keeps the scan claimed.
  async extendLock(scanId: number): Promise<void> {
    await this.dataSource.query(
      `UPDATE "dish_scans" SET "locked_until" = now() + make_interval(secs => $1) WHERE "id" = $2`,
      [DISH_SCAN_WORKER.LOCK_SECONDS, scanId],
    );
  }

  // Neither the dish nor its category is soft-deleted (the inner join adds both filters).
  isDishAlive(dishId: number): Promise<boolean> {
    return this.dataSource
      .getRepository(Dish)
      .createQueryBuilder('dish')
      .innerJoin('dish.category', 'category')
      .where('dish.id = :dishId', { dishId })
      .getExists();
  }

  isDiscarded(scanId: number): Promise<boolean> {
    return this.dataSource
      .getRepository(DishScan)
      .existsBy({ id: scanId, status: DishScanStatus.DISCARDED });
  }

  // The dish is gone: the scan ends as discarded, never applied. Guarded like every transition.
  markDiscarded(
    scanId: number,
    fromStatus: DishScanStatus,
    failureReason: string,
  ): Promise<boolean> {
    return runInTransaction(this.dataSource, async (manager) => {
      const result = await manager.update(
        DishScan,
        { id: scanId, status: fromStatus },
        {
          ...RELEASED,
          status: DishScanStatus.DISCARDED,
          photosCount: 0,
          failureReason,
        },
      );
      if (!wasUpdated(result)) return false;
      await manager.delete(DishScanPhoto, { scanId });
      return true;
    });
  }

  async findPhotoIndexes(scanId: number): Promise<number[]> {
    const photos = await this.dataSource.getRepository(DishScanPhoto).find({
      select: { index: true },
      where: { scanId },
      order: { index: 'ASC' },
    });
    return photos.map((photo) => photo.index);
  }

  async markProcessing(
    scanId: number,
    providerName: string,
    jobId: string,
    firstPollAt: Date,
  ): Promise<boolean> {
    const now = new Date();
    return wasUpdated(
      await this.dataSource.getRepository(DishScan).update(
        { id: scanId, status: DishScanStatus.QUEUED, providerJobId: IsNull() },
        {
          status: DishScanStatus.PROCESSING,
          provider: providerName,
          providerJobId: jobId,
          processingStartedAt: now,
          providerProgress: null,
          attempts: 0,
          nextAttemptAt: firstPollAt,
          lockedUntil: null,
        },
      ),
    );
  }

  // A successful poll: resets the step's attempts and waits for the next one.
  async scheduleNextPoll(
    scanId: number,
    progress: number | null,
    nextPollAt: Date,
  ): Promise<boolean> {
    return wasUpdated(
      await this.dataSource.getRepository(DishScan).update(
        { id: scanId, status: DishScanStatus.PROCESSING },
        {
          providerProgress: progress,
          attempts: 0,
          nextAttemptAt: nextPollAt,
          lockedUntil: null,
        },
      ),
    );
  }

  async markOptimizing(
    scanId: number,
    progress: number | null,
  ): Promise<boolean> {
    return wasUpdated(
      await this.dataSource.getRepository(DishScan).update(
        { id: scanId, status: DishScanStatus.PROCESSING },
        {
          status: DishScanStatus.OPTIMIZING,
          providerProgress: progress,
          attempts: 0,
          nextAttemptAt: () => 'now()',
          lockedUntil: null,
        },
      ),
    );
  }

  // A failed attempt of the current step, tried again at `nextAttemptAt`.
  async scheduleRetry(
    scanId: number,
    status: DishScanStatus,
    attempts: number,
    nextAttemptAt: Date,
  ): Promise<boolean> {
    return wasUpdated(
      await this.dataSource
        .getRepository(DishScan)
        .update(
          { id: scanId, status },
          { attempts, nextAttemptAt, lockedUntil: null },
        ),
    );
  }

  // The photo rows go with the files: the scan no longer has photos.
  markReady(scanId: number, model: ReadyModel): Promise<boolean> {
    return runInTransaction(this.dataSource, async (manager) => {
      const result = await manager.update(
        DishScan,
        { id: scanId, status: DishScanStatus.OPTIMIZING },
        {
          ...model,
          ...RELEASED,
          status: DishScanStatus.READY,
          failureReason: null,
          attempts: 0,
        },
      );
      if (!wasUpdated(result)) return false;
      await manager.delete(DishScanPhoto, { scanId });
      return true;
    });
  }

  // Keeps the dish's slot (it was consumed when the scan was sent).
  markFailed(
    scanId: number,
    fromStatus: DishScanStatus,
    failureReason: string,
  ): Promise<boolean> {
    return runInTransaction(this.dataSource, async (manager) => {
      const result = await manager.update(
        DishScan,
        { id: scanId, status: fromStatus },
        { ...RELEASED, status: DishScanStatus.FAILED, failureReason },
      );
      if (!wasUpdated(result)) return false;
      await manager.delete(DishScanPhoto, { scanId });
      return true;
    });
  }

  /**
   * Webhook: the provider says the job changed, so the scan is polled on the
   * next tick instead of waiting for its timer. Idempotent; an unknown or
   * finished job changes nothing.
   */
  async markDueByJobId(jobId: string): Promise<boolean> {
    return wasUpdated(
      await this.dataSource
        .getRepository(DishScan)
        .update(
          { providerJobId: jobId, status: DishScanStatus.PROCESSING },
          { nextAttemptAt: () => 'now()' },
        ),
    );
  }
}
