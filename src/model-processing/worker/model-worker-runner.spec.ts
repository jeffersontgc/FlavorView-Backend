import { EventEmitter } from 'node:events';
import { MODEL_PROCESSING } from '../../utils/constants.js';
import type { ModelProcessingConfig } from '../model-processing.config.js';
import { ModelProcessingError } from '../model-processing.error.js';
import type {
  ModelWorkerJob,
  ModelWorkerResult,
} from './model-worker.messages.js';
import { ModelWorkerRunner } from './model-worker-runner.js';

interface FakeWorkerOptions {
  workerData: ModelWorkerJob;
  transferList: ArrayBuffer[];
  resourceLimits: { maxOldGenerationSizeMb: number };
}

// Stands in for a worker thread: the test decides what it answers.
const workers = vi.hoisted(
  () =>
    [] as Array<
      EventEmitter & {
        options: FakeWorkerOptions;
        terminate: () => Promise<number>;
      }
    >,
);
vi.mock('node:worker_threads', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Worker extends Emitter {
    terminate = vi.fn(async () => 1);
    constructor(
      readonly path: string,
      readonly options: FakeWorkerOptions,
    ) {
      super();
      workers.push(this as never);
    }
  }
  return { Worker };
});

const OPTIMIZED = new Uint8Array([7, 7, 7]);

const CONFIG: ModelProcessingConfig = {
  usdPythonBin: 'python3',
  workerMaxConcurrentJobs: MODEL_PROCESSING.WORKER_MAX_CONCURRENT_JOBS,
  workerMaxHeapMb: MODEL_PROCESSING.WORKER_MAX_HEAP_MB,
};

const answer = (index: number, result: ModelWorkerResult): void => {
  workers[index].emit('message', result);
};

const captureError = async (
  promise: Promise<unknown>,
): Promise<ModelProcessingError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ModelProcessingError) return error;
    throw error;
  }
  throw new Error('Expected a ModelProcessingError');
};

describe('ModelWorkerRunner (mocked worker threads)', () => {
  let runner: ModelWorkerRunner;

  beforeEach(() => {
    workers.length = 0;
    runner = new ModelWorkerRunner(CONFIG);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs the job in a worker with a heap limit and returns its answer', async () => {
    const pending = runner.optimize(Buffer.from([1, 2, 3]), 27);
    await vi.waitFor(() => expect(workers).toHaveLength(1));

    answer(0, { ok: true, kind: 'optimize', glb: OPTIMIZED });

    expect(await pending).toEqual(Buffer.from(OPTIMIZED));
    expect(workers[0].options.workerData).toMatchObject({
      kind: 'optimize',
      plateDiameterCm: 27,
    });
    expect(workers[0].options.resourceLimits.maxOldGenerationSizeMb).toBe(
      MODEL_PROCESSING.WORKER_MAX_HEAP_MB,
    );
  });

  it("transfers a copy, never detaching the caller's buffer", async () => {
    const input = Buffer.from([4, 5, 6]);
    const pending = runner.optimize(input, 27);
    await vi.waitFor(() => expect(workers).toHaveLength(1));

    expect(workers[0].options.transferList[0]).not.toBe(input.buffer);
    answer(0, { ok: true, kind: 'optimize', glb: OPTIMIZED });
    await pending;

    expect(input).toEqual(Buffer.from([4, 5, 6]));
  });

  it('rebuilds a known error code sent back by the worker', async () => {
    const pending = captureError(runner.optimize(Buffer.from([1]), 27));
    await vi.waitFor(() => expect(workers).toHaveLength(1));

    answer(0, {
      ok: false,
      code: 'MODEL_TOO_LARGE',
      message: 'no budget step fits 5.00 MB',
    });

    expect(await pending).toMatchObject({
      code: 'MODEL_TOO_LARGE',
      retryable: false,
      detail: 'no budget step fits 5.00 MB',
    });
  });

  it('turns an unknown failure into WORKER_FAILED', async () => {
    const pending = captureError(runner.buildUsdSource(Buffer.from([1])));
    await vi.waitFor(() => expect(workers).toHaveLength(1));

    answer(0, { ok: false, code: null, message: 'TypeError: boom' });

    expect(await pending).toMatchObject({
      code: 'WORKER_FAILED',
      retryable: true,
    });
  });

  it.each([
    [
      'crashes (or runs out of memory)',
      (worker: EventEmitter) =>
        worker.emit('error', new Error('ERR_WORKER_OUT_OF_MEMORY')),
    ],
    [
      'exits without an answer',
      (worker: EventEmitter) => worker.emit('exit', 1),
    ],
  ])('rejects with WORKER_FAILED when the worker %s', async (_case, fail) => {
    const pending = captureError(runner.optimize(Buffer.from([1]), 27));
    await vi.waitFor(() => expect(workers).toHaveLength(1));

    fail(workers[0]);

    expect(await pending).toMatchObject({
      code: 'WORKER_FAILED',
      retryable: true,
    });
  });

  it('terminates a worker that runs past its timeout and rejects with WORKER_FAILED', async () => {
    vi.useFakeTimers();
    const pending = captureError(runner.optimize(Buffer.from([1]), 27));
    await vi.waitFor(() => expect(workers).toHaveLength(1));

    await vi.advanceTimersByTimeAsync(
      MODEL_PROCESSING.WORKER_OPTIMIZE_TIMEOUT_MS,
    );

    const error = await pending;
    expect(error).toMatchObject({ code: 'WORKER_FAILED', retryable: true });
    expect(error.detail).toContain('timed out');
    expect(workers[0].terminate).toHaveBeenCalled();
  });

  it('runs at most two workers at a time; the third job waits for a free slot', async () => {
    const jobs = [0, 1, 2].map(() => runner.optimize(Buffer.from([1]), 27));
    await vi.waitFor(() =>
      expect(workers).toHaveLength(MODEL_PROCESSING.WORKER_MAX_CONCURRENT_JOBS),
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(workers).toHaveLength(2);

    answer(0, { ok: true, kind: 'optimize', glb: OPTIMIZED });
    await vi.waitFor(() => expect(workers).toHaveLength(3));
    answer(1, { ok: true, kind: 'optimize', glb: OPTIMIZED });
    answer(2, { ok: true, kind: 'optimize', glb: OPTIMIZED });

    await expect(Promise.all(jobs)).resolves.toHaveLength(3);
  });

  it('frees the slot of a failed job', async () => {
    const failing = captureError(runner.optimize(Buffer.from([1]), 27));
    const second = runner.optimize(Buffer.from([1]), 27);
    const third = runner.optimize(Buffer.from([1]), 27);
    await vi.waitFor(() => expect(workers).toHaveLength(2));

    workers[0].emit('error', new Error('crash'));
    await failing;
    await vi.waitFor(() => expect(workers).toHaveLength(3));
    answer(1, { ok: true, kind: 'optimize', glb: OPTIMIZED });
    answer(2, { ok: true, kind: 'optimize', glb: OPTIMIZED });

    await expect(Promise.all([second, third])).resolves.toHaveLength(2);
  });

  it('honours a small-instance config: one worker at a time, with its heap cap', async () => {
    const smallRunner = new ModelWorkerRunner({
      ...CONFIG,
      workerMaxConcurrentJobs: 1,
      workerMaxHeapMb: 256,
    });
    const jobs = [0, 1].map(() => smallRunner.optimize(Buffer.from([1]), 27));
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    await new Promise((resolve) => setImmediate(resolve));
    expect(workers).toHaveLength(1);
    expect(workers[0].options.resourceLimits.maxOldGenerationSizeMb).toBe(256);

    answer(0, { ok: true, kind: 'optimize', glb: OPTIMIZED });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    answer(1, { ok: true, kind: 'optimize', glb: OPTIMIZED });

    await expect(Promise.all(jobs)).resolves.toHaveLength(2);
  });
});
