import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { PhotogrammetryProvider } from '../../photogrammetry/photogrammetry-provider.js';
import { photogrammetryConfig } from '../../photogrammetry/photogrammetry.config.js';
import { DISH_SCAN_WORKER } from '../../utils/constants.js';
import { DishScanPipeline } from './dish-scan-pipeline.service.js';
import { DishScanQueueRepository } from './dish-scan-queue.repository.js';

/**
 * Drives the scans sent to processing. Every API process runs it; the claim
 * (FOR UPDATE SKIP LOCKED + a 2 min lease) keeps two processes off the same
 * scan. No Redis: the queue is the dish_scans table itself.
 */
@Injectable()
export class DishScanWorker {
  private readonly logger = new Logger(DishScanWorker.name);
  // A slow tick must not overlap the next one in the same process.
  private isTicking = false;

  constructor(
    private readonly queue: DishScanQueueRepository,
    private readonly pipeline: DishScanPipeline,
    private readonly provider: PhotogrammetryProvider,
    @Inject(photogrammetryConfig.KEY)
    private readonly config: ConfigType<typeof photogrammetryConfig>,
  ) {}

  // Owns its errors: a rethrow from a scheduled handler would reach the
  // process-level handlers, and the next tick must run anyway.
  @Interval(DISH_SCAN_WORKER.TICK_MS)
  async tick(): Promise<void> {
    if (!this.config.isWorkerEnabled || this.isTicking) return;
    this.isTicking = true;
    try {
      const scans = await this.queue.claimDueScans(
        DISH_SCAN_WORKER.CLAIM_BATCH_SIZE,
        this.provider.name,
      );
      await Promise.all(scans.map((scan) => this.pipeline.run(scan)));
    } catch (error) {
      this.logger.error(
        'Scan worker tick failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.isTicking = false;
    }
  }
}
