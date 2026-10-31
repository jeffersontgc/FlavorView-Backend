import { Injectable, Logger } from '@nestjs/common';
import { ModelOptimizer } from '../../model-processing/model-optimizer.js';
import { ModelProcessingError } from '../../model-processing/model-processing.error.js';
import { UsdzConverter } from '../../model-processing/usdz-converter.js';
import { PhotogrammetryProvider } from '../../photogrammetry/photogrammetry-provider.js';
import { PhotogrammetryError } from '../../photogrammetry/photogrammetry.error.js';
import { FileStorage } from '../../storage/file-storage.js';
import {
  DISH_SCAN_FAILURE_REASONS,
  DISH_SCAN_LIMITS,
  DISH_SCAN_WORKER,
  MODEL_CONTENT_TYPES,
} from '../../utils/constants.js';
import { DishScanStatus } from '../../utils/enums/dish-scans.js';
import type { DishScan } from '../dish-scans.entity.js';
import {
  buildScanModelKey,
  buildScanPhotoKey,
  buildScanPhotosPrefix,
  buildScanPrefix,
} from '../utils/scan-keys.js';
import { DishScanQueueRepository } from './dish-scan-queue.repository.js';
import { getRetryDelayMs } from './retry-delay.js';

// Reason kept when a step runs out of attempts on an error of our own side.
const FALLBACK_REASON_BY_STATUS: Partial<Record<DishScanStatus, string>> = {
  [DishScanStatus.QUEUED]: DISH_SCAN_FAILURE_REASONS.PHOTOS_MISSING,
  [DishScanStatus.PROCESSING]: DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
  [DishScanStatus.OPTIMIZING]: DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING,
};

const msFromNow = (delayMs: number): Date => new Date(Date.now() + delayMs);

// Errors that know whether the step may run again and what the owner reads.
const asClassifiedError = (
  error: unknown,
): PhotogrammetryError | ModelProcessingError | null =>
  error instanceof PhotogrammetryError || error instanceof ModelProcessingError
    ? error
    : null;

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * One step of a claimed scan, chosen by its status:
 * - queued: send the photos to the provider (the only step that costs a
 *   credit, and the only one that never runs twice once it succeeded);
 * - processing: poll the provider job;
 * - optimizing: download, optimize, convert and store the model.
 * A retryable failure repeats only the current step, with backoff, up to
 * DISH_SCAN_WORKER.MAX_ATTEMPTS_PER_STEP; then the scan fails.
 */
@Injectable()
export class DishScanPipeline {
  private readonly logger = new Logger(DishScanPipeline.name);

  constructor(
    private readonly queue: DishScanQueueRepository,
    private readonly provider: PhotogrammetryProvider,
    private readonly storage: FileStorage,
    private readonly optimizer: ModelOptimizer,
    private readonly usdzConverter: UsdzConverter,
  ) {}

  async run(scan: DishScan): Promise<void> {
    try {
      if (!(await this.queue.isDishAlive(scan.dishId))) {
        await this.discardForDeletedDish(scan);
        return;
      }
      if (scan.status === DishScanStatus.QUEUED) await this.createJob(scan);
      else if (scan.status === DishScanStatus.PROCESSING)
        await this.pollJob(scan);
      else if (scan.status === DishScanStatus.OPTIMIZING)
        await this.buildModel(scan);
    } catch (error) {
      await this.handleStepError(scan, error);
    }
  }

  private async createJob(scan: DishScan): Promise<void> {
    const indexes = await this.queue.findPhotoIndexes(scan.id);
    if (indexes.length < DISH_SCAN_LIMITS.MIN_PHOTOS) {
      await this.fail(scan, DISH_SCAN_FAILURE_REASONS.PHOTOS_MISSING);
      return;
    }
    const photos = await Promise.all(
      indexes.map((index) =>
        this.storage.read(buildScanPhotoKey(scan.uuid, index)),
      ),
    );

    await this.queue.extendLock(scan.id);
    const { jobId } = await this.sendPhotos(scan, photos);
    await this.recordJob(scan, jobId);
  }

  /**
   * The only paid call. Once the request may have reached the provider, no
   * failure is retried automatically (a retry could create a second job):
   * only an error the provider marks retryable (a connection that never
   * opened) runs again. The owner retries by hand, as a new scan.
   */
  private async sendPhotos(
    scan: DishScan,
    photos: Buffer[],
  ): Promise<{ jobId: string }> {
    try {
      return await this.provider.createJob(photos);
    } catch (error) {
      // The provider knows whether its request left: it alone marks an error retryable
      if (error instanceof PhotogrammetryError) throw error;
      this.logger.error(
        `Scan ${scan.uuid}: provider upload failed unexpectedly: ${describeError(error)}`,
      );
      throw new PhotogrammetryError(
        describeError(error),
        false,
        DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
      );
    }
  }

  /**
   * The job exists (and was paid for): from here on nothing may lead to a
   * second createJob, so a failed write fails the scan instead of retrying.
   */
  private async recordJob(scan: DishScan, jobId: string): Promise<void> {
    try {
      const isRecorded = await this.queue.markProcessing(
        scan.id,
        this.provider.name,
        jobId,
        msFromNow(DISH_SCAN_WORKER.POLL_INTERVAL_MS),
      );
      if (!isRecorded) {
        this.logger.error(
          `Scan ${scan.uuid}: job ${jobId} created but the scan was no longer queued`,
        );
        return;
      }
      this.logger.log(`Scan ${scan.uuid}: processing as job ${jobId}`);
    } catch (error) {
      this.logger.error(
        `Scan ${scan.uuid}: job ${jobId} created but not recorded: ${describeError(error)}`,
      );
      throw new PhotogrammetryError(
        describeError(error),
        false,
        DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
      );
    }
  }

  private async pollJob(scan: DishScan): Promise<void> {
    const startedAt = scan.processingStartedAt ?? scan.updatedAt;
    if (
      Date.now() - startedAt.getTime() >
      DISH_SCAN_WORKER.PROCESSING_TIMEOUT_MS
    ) {
      await this.fail(scan, DISH_SCAN_FAILURE_REASONS.PROVIDER_TIMEOUT);
      return;
    }

    const job = await this.provider.getJob(this.requireJobId(scan));
    const progress = job.progress ?? null;
    if (job.state === 'failed') {
      await this.fail(
        scan,
        job.failureReason ?? DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
      );
      return;
    }
    if (job.state === 'done') {
      if (await this.queue.markOptimizing(scan.id, progress)) {
        this.logger.log(`Scan ${scan.uuid}: model ready at the provider`);
      }
      return;
    }
    await this.queue.scheduleNextPoll(
      scan.id,
      progress,
      msFromNow(DISH_SCAN_WORKER.POLL_INTERVAL_MS),
    );
  }

  private async buildModel(scan: DishScan): Promise<void> {
    await this.queue.extendLock(scan.id);
    const downloaded = await this.provider.downloadModel(
      this.requireJobId(scan),
    );

    await this.queue.extendLock(scan.id);
    const glb = await this.optimizer.optimize(downloaded, scan.plateDiameterCm);
    await this.queue.extendLock(scan.id);
    const usdz = await this.usdzConverter.convert(glb);

    const glbKey = buildScanModelKey(scan.uuid, 'glb');
    const usdzKey = buildScanModelKey(scan.uuid, 'usdz');
    await this.storage.put(glbKey, glb, MODEL_CONTENT_TYPES.glb);
    await this.storage.put(usdzKey, usdz, MODEL_CONTENT_TYPES.usdz);

    const isReady = await this.queue.markReady(scan.id, {
      glbKey,
      usdzKey,
      sizeBytes: glb.length,
    });
    if (!isReady) {
      // Discarded meanwhile (its dish was deleted): the model just stored is an orphan
      if (await this.queue.isDiscarded(scan.id)) await this.deleteFiles(scan);
      return;
    }
    this.logger.log(`Scan ${scan.uuid}: ready (${glb.length} bytes)`);
    await this.deletePhotos(scan);
  }

  private async handleStepError(scan: DishScan, error: unknown): Promise<void> {
    const classifiedError = asClassifiedError(error);
    const isRetryable = classifiedError?.retryable ?? true;
    const failureReason =
      classifiedError?.failureReason ??
      FALLBACK_REASON_BY_STATUS[scan.status] ??
      DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING;
    const attempts = scan.attempts + 1;
    this.logger.warn(
      `Scan ${scan.uuid} (${scan.status}) attempt ${attempts}: ${describeError(error)}`,
    );

    try {
      if (!isRetryable || attempts >= DISH_SCAN_WORKER.MAX_ATTEMPTS_PER_STEP) {
        await this.fail(scan, failureReason);
        return;
      }
      await this.queue.scheduleRetry(
        scan.id,
        scan.status,
        attempts,
        msFromNow(getRetryDelayMs(attempts)),
      );
    } catch (recordError) {
      // The lock expires and the step is claimed again.
      this.logger.error(
        `Scan ${scan.uuid}: could not record the failed attempt: ${describeError(recordError)}`,
      );
    }
  }

  // The dish (or its category) was deleted: the scan is discarded, never applied.
  private async discardForDeletedDish(scan: DishScan): Promise<void> {
    const isDiscarded = await this.queue.markDiscarded(
      scan.id,
      scan.status,
      DISH_SCAN_FAILURE_REASONS.DISH_DELETED,
    );
    if (!isDiscarded) return;
    this.logger.warn(`Scan ${scan.uuid}: discarded, its dish was deleted`);
    await this.deleteFiles(scan);
  }

  // Every file of the scan (photos and any model); a leftover is logged, never fatal.
  private async deleteFiles(scan: DishScan): Promise<void> {
    try {
      await this.storage.deletePrefix(buildScanPrefix(scan.uuid));
    } catch (error) {
      this.logger.error(
        `Scan ${scan.uuid}: files not deleted: ${describeError(error)}`,
      );
    }
  }

  private async fail(scan: DishScan, failureReason: string): Promise<void> {
    if (!(await this.queue.markFailed(scan.id, scan.status, failureReason)))
      return;
    this.logger.warn(`Scan ${scan.uuid}: failed (${failureReason})`);
    await this.deletePhotos(scan);
  }

  // Photos go once the scan ends; a leftover file is logged, never fatal.
  private async deletePhotos(scan: DishScan): Promise<void> {
    try {
      await this.storage.deletePrefix(buildScanPhotosPrefix(scan.uuid));
    } catch (error) {
      this.logger.error(
        `Scan ${scan.uuid}: photos not deleted: ${describeError(error)}`,
      );
    }
  }

  private requireJobId(scan: DishScan): string {
    if (!scan.providerJobId) {
      throw new PhotogrammetryError(
        `Scan ${scan.uuid} is ${scan.status} without a provider job`,
        false,
        DISH_SCAN_FAILURE_REASONS.JOB_NOT_FOUND,
      );
    }
    return scan.providerJobId;
  }
}
