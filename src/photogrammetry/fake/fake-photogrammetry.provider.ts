import { Logger } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import {
  DISH_SCAN_FAILURE_REASONS,
  FAKE_PHOTOGRAMMETRY,
  PROGRESS_MAX,
} from '../../utils/constants.js';
import {
  PhotogrammetryProvider,
  type PhotogrammetryJob,
  type PhotogrammetryJobStatus,
} from '../photogrammetry-provider.js';
import { PhotogrammetryError } from '../photogrammetry.error.js';

export interface FakeProviderOptions {
  shouldFailJobs: boolean;
  downloadFailures: number;
  modelPath: string;
}

const JOB_ID_SEPARATOR = '-';

// The creation time travels in the job id, so any API process (not only the
// one that created the job) answers the same status.
const readCreatedAt = (jobId: string): number =>
  Number(jobId.split(JOB_ID_SEPARATOR)[1]);

/**
 * Deterministic stand-in for KIRI (development and tests): no network, no
 * credits. A job is processing for FAKE_PHOTOGRAMMETRY.PROCESSING_MS, with a
 * linear progress, then done; the model is the repo fixture
 * (test/fixtures/plate.glb). FAKE_PROVIDER_FAIL=1 makes every job fail and
 * FAKE_PROVIDER_DOWNLOAD_FAILURES=N fails the first N downloads of each job
 * (counted per process).
 */
export class FakePhotogrammetryProvider extends PhotogrammetryProvider {
  readonly name = 'fake';
  private readonly logger = new Logger(FakePhotogrammetryProvider.name);
  private readonly downloadAttemptsByJob = new Map<string, number>();

  constructor(private readonly options: FakeProviderOptions) {
    super();
  }

  createJob(photos: Buffer[]): Promise<PhotogrammetryJob> {
    const jobId = [
      FAKE_PHOTOGRAMMETRY.JOB_ID_PREFIX,
      Date.now(),
      uuidv4(),
    ].join(JOB_ID_SEPARATOR);
    this.logger.log(`Fake job ${jobId} created (${photos.length} photos)`);
    return Promise.resolve({ jobId });
  }

  getJob(jobId: string): Promise<PhotogrammetryJobStatus> {
    if (this.options.shouldFailJobs) {
      return Promise.resolve({
        state: 'failed',
        failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
      });
    }
    const createdAt = readCreatedAt(jobId);
    // Not a fake job id (e.g. a KIRI serialize): unknown here, as KIRI's 2006.
    if (!Number.isFinite(createdAt)) {
      return Promise.resolve({
        state: 'failed',
        failureReason: DISH_SCAN_FAILURE_REASONS.JOB_NOT_FOUND,
      });
    }
    const elapsedMs = Date.now() - createdAt;
    if (elapsedMs >=FAKE_PHOTOGRAMMETRY.PROCESSING_MS) {
      return Promise.resolve({ state: 'done', progress: PROGRESS_MAX });
    }
    const progress = Math.floor(
      (elapsedMs / FAKE_PHOTOGRAMMETRY.PROCESSING_MS) * PROGRESS_MAX,
    );
    return Promise.resolve({ state: 'processing', progress });
  }

  async downloadModel(jobId: string): Promise<Buffer> {
    const attempts = (this.downloadAttemptsByJob.get(jobId) ?? 0) + 1;
    this.downloadAttemptsByJob.set(jobId, attempts);
    if (attempts <= this.options.downloadFailures) {
      throw new PhotogrammetryError(
        `Fake job ${jobId}: forced download failure ${attempts}/${this.options.downloadFailures}`,
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      );
    }
    this.downloadAttemptsByJob.delete(jobId);
    return readFile(resolve(this.options.modelPath));
  }
}
