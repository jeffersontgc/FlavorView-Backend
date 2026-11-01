import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import { modelProcessingConfig } from '../model-processing.config.js';
import {
  MODEL_PROCESSING_ERROR_CODES,
  ModelProcessingError,
  type ModelProcessingErrorCode,
} from '../model-processing.error.js';
import type { UsdPackageSource } from '../usdz/usd-layer.builder.js';
import type {
  ModelWorkerJob,
  ModelWorkerResult,
} from './model-worker.messages.js';

// Compiled next to this file (dist/model-processing/worker/).
const WORKER_SCRIPT_PATH = join(
  import.meta.dirname,
  'model-processing.worker.js',
);

const KNOWN_ERROR_CODES = new Set<string>(
  Object.values(MODEL_PROCESSING_ERROR_CODES),
);

const toModelProcessingError = (
  result: Extract<ModelWorkerResult, { ok: false }>,
): Error =>
  result.code && KNOWN_ERROR_CODES.has(result.code)
    ? new ModelProcessingError(
        result.code as ModelProcessingErrorCode,
        result.message,
      )
    : new ModelProcessingError('WORKER_FAILED', result.message);

// A copy that owns its whole ArrayBuffer, so it can be transferred without
// detaching a shared Buffer pool slab of the caller.
const toTransferableCopy = (data: Buffer): Uint8Array<ArrayBuffer> =>
  new Uint8Array(data);

/**
 * Runs the CPU-heavy model steps (optimize, USD layer) in a worker thread,
 * one thread per job, so the API event loop never blocks on them:
 * - at most `workerMaxConcurrentJobs` threads at a time (the rest wait for
 *   a slot), each with a heap of `workerMaxHeapMb`;
 * - the input is transferred, not copied, and so is the answer;
 * - a timeout terminates the thread; a crash, an out-of-memory or a timeout
 *   rejects with WORKER_FAILED (retryable), never takes the API down.
 */
@Injectable()
export class ModelWorkerRunner {
  private readonly logger = new Logger(ModelWorkerRunner.name);
  private runningJobs = 0;
  private readonly waitingJobs: Array<() => void> = [];

  constructor(
    @Inject(modelProcessingConfig.KEY)
    private readonly config: ConfigType<typeof modelProcessingConfig>,
  ) {}

  async optimize(glb: Buffer, plateDiameterCm: number): Promise<Buffer> {
    const input = toTransferableCopy(glb);
    const result = await this.run(
      { kind: 'optimize', glb: input, plateDiameterCm },
      [input.buffer],
      MODEL_PROCESSING.WORKER_OPTIMIZE_TIMEOUT_MS,
    );
    if (result.kind !== 'optimize')
      throw new ModelProcessingError('WORKER_FAILED', 'unexpected answer');
    return Buffer.from(
      result.glb.buffer,
      result.glb.byteOffset,
      result.glb.byteLength,
    );
  }

  async buildUsdSource(glb: Buffer): Promise<UsdPackageSource> {
    const input = toTransferableCopy(glb);
    const result = await this.run(
      { kind: 'usd-source', glb: input },
      [input.buffer],
      MODEL_PROCESSING.WORKER_USD_SOURCE_TIMEOUT_MS,
    );
    if (result.kind !== 'usd-source')
      throw new ModelProcessingError('WORKER_FAILED', 'unexpected answer');
    return result.source;
  }

  private async run(
    job: ModelWorkerJob,
    transferList: ArrayBuffer[],
    timeoutMs: number,
  ): Promise<Extract<ModelWorkerResult, { ok: true }>> {
    await this.acquireSlot();
    try {
      const result = await this.runInThread(job, transferList, timeoutMs);
      if (!result.ok) throw toModelProcessingError(result);
      return result;
    } finally {
      this.releaseSlot();
    }
  }

  private runInThread(
    job: ModelWorkerJob,
    transferList: ArrayBuffer[],
    timeoutMs: number,
  ): Promise<ModelWorkerResult> {
    return new Promise((resolve, reject) => {
      const startedAt = Date.now();
      let isSettled = false;
      const worker = new Worker(WORKER_SCRIPT_PATH, {
        workerData: job,
        transferList,
        resourceLimits: {
          maxOldGenerationSizeMb: this.config.workerMaxHeapMb,
        },
      });
      const settle = (outcome: () => void): void => {
        if (isSettled) return;
        isSettled = true;
        clearTimeout(timer);
        outcome();
      };
      const fail = (detail: string, cause?: unknown): void =>
        settle(() =>
          reject(
            new ModelProcessingError(
              'WORKER_FAILED',
              `${job.kind}: ${detail}`,
              { cause },
            ),
          ),
        );

      const timer = setTimeout(() => {
        fail(`timed out after ${timeoutMs} ms`);
        void worker.terminate();
      }, timeoutMs);

      worker.once('message', (result: ModelWorkerResult) => {
        this.logger.log(
          `Model worker ${job.kind} finished in ${Date.now() - startedAt} ms`,
        );
        settle(() => resolve(result));
      });
      worker.once('error', (error) => fail(`crashed: ${error.message}`, error));
      worker.once('exit', (exitCode) =>
        fail(`exited with code ${exitCode} without an answer`),
      );
    });
  }

  private async acquireSlot(): Promise<void> {
    if (this.runningJobs < this.config.workerMaxConcurrentJobs) {
      this.runningJobs++;
      return;
    }
    // The slot is handed over by releaseSlot, so the count stays the same.
    await new Promise<void>((resolve) => this.waitingJobs.push(resolve));
  }

  private releaseSlot(): void {
    const next = this.waitingJobs.shift();
    if (next) next();
    else this.runningJobs--;
  }
}
