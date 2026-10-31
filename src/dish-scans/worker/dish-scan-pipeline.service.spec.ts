import { Test } from '@nestjs/testing';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { ModelOptimizer } from '../../model-processing/model-optimizer.js';
import { ModelProcessingError } from '../../model-processing/model-processing.error.js';
import { UsdzConverter } from '../../model-processing/usdz-converter.js';
import {
  FakePhotogrammetryProvider,
  type FakeProviderOptions,
} from '../../photogrammetry/fake/fake-photogrammetry.provider.js';
import { PhotogrammetryProvider } from '../../photogrammetry/photogrammetry-provider.js';
import { DEFAULT_FAKE_MODEL_PATH } from '../../photogrammetry/photogrammetry.config.js';
import { PhotogrammetryError } from '../../photogrammetry/photogrammetry.error.js';
import { FileStorage } from '../../storage/file-storage.js';
import {
  DISH_SCAN_FAILURE_REASONS,
  DISH_SCAN_LIMITS,
  DISH_SCAN_WORKER,
  MODEL_CONTENT_TYPES,
} from '../../utils/constants.js';
import {
  DishScanStatus,
  WORKER_DISH_SCAN_STATUSES,
} from '../../utils/enums/dish-scans.js';
import { DishScan } from '../dish-scans.entity.js';
import { getScanStage } from '../utils/scan-stage.js';
import { DishScanPipeline } from './dish-scan-pipeline.service.js';
import {
  DishScanQueueRepository,
  type ReadyModel,
} from './dish-scan-queue.repository.js';

const START = new Date('2026-10-31T12:00:00Z');
const DISH_ID = 7;
const PLATE_DIAMETER_CM = 24;
const OPTIMIZED_GLB = Buffer.from('optimized');
const USDZ = Buffer.from('usdz');
const TWO_HOURS_MS = DISH_SCAN_WORKER.PROCESSING_TIMEOUT_MS;

/**
 * The scans table as DishScanQueueRepository sees it: every transition is
 * guarded by the status it expects and answers false otherwise, like the
 * real UPDATE ... WHERE status = ...
 */
const buildQueue = () => {
  const scans = new Map<number, DishScan>();
  const photoIndexes = new Map<number, number[]>();
  const aliveDishIds = new Set([DISH_ID]);
  const update = (
    scanId: number,
    expected: Partial<DishScan>,
    changes: Partial<DishScan>,
  ): boolean => {
    const scan = scans.get(scanId);
    const matches =
      scan &&
      Object.entries(expected).every(
        ([key, value]) => scan[key as keyof DishScan] === value,
      );
    if (!scan || !matches) return false;
    Object.assign(scan, changes);
    return true;
  };
  const released = { lockedUntil: null, nextAttemptAt: null };

  const queue = {
    extendLock: vi.fn(async () => undefined),
    isDishAlive: vi.fn(async (dishId: number) => aliveDishIds.has(dishId)),
    findPhotoIndexes: vi.fn(
      async (scanId: number) => photoIndexes.get(scanId) ?? [],
    ),
    markProcessing: vi.fn(
      async (
        scanId: number,
        provider: string,
        jobId: string,
        firstPollAt: Date,
      ) =>
        update(
          scanId,
          { status: DishScanStatus.QUEUED, providerJobId: null },
          {
            status: DishScanStatus.PROCESSING,
            provider,
            providerJobId: jobId,
            processingStartedAt: new Date(),
            providerProgress: null,
            attempts: 0,
            nextAttemptAt: firstPollAt,
            lockedUntil: null,
          },
        ),
    ),
    scheduleNextPoll: vi.fn(
      async (scanId: number, progress: number | null, nextPollAt: Date) =>
        update(
          scanId,
          { status: DishScanStatus.PROCESSING },
          {
            providerProgress: progress,
            attempts: 0,
            nextAttemptAt: nextPollAt,
            lockedUntil: null,
          },
        ),
    ),
    markOptimizing: vi.fn(async (scanId: number, progress: number | null) =>
      update(
        scanId,
        { status: DishScanStatus.PROCESSING },
        {
          status: DishScanStatus.OPTIMIZING,
          providerProgress: progress,
          attempts: 0,
          nextAttemptAt: new Date(),
          lockedUntil: null,
        },
      ),
    ),
    scheduleRetry: vi.fn(
      async (
        scanId: number,
        status: DishScanStatus,
        attempts: number,
        nextAttemptAt: Date,
      ) =>
        update(
          scanId,
          { status },
          { attempts, nextAttemptAt, lockedUntil: null },
        ),
    ),
    markReady: vi.fn(async (scanId: number, model: ReadyModel) => {
      const isReady = update(
        scanId,
        { status: DishScanStatus.OPTIMIZING },
        {
          ...model,
          ...released,
          status: DishScanStatus.READY,
          failureReason: null,
          attempts: 0,
        },
      );
      if (isReady) photoIndexes.delete(scanId);
      return isReady;
    }),
    markFailed: vi.fn(
      async (
        scanId: number,
        fromStatus: DishScanStatus,
        failureReason: string,
      ) => {
        const isFailed = update(
          scanId,
          { status: fromStatus },
          { ...released, status: DishScanStatus.FAILED, failureReason },
        );
        if (isFailed) photoIndexes.delete(scanId);
        return isFailed;
      },
    ),
    markDiscarded: vi.fn(
      async (
        scanId: number,
        fromStatus: DishScanStatus,
        failureReason: string,
      ) => {
        const isDiscarded = update(
          scanId,
          { status: fromStatus },
          {
            ...released,
            status: DishScanStatus.DISCARDED,
            photosCount: 0,
            failureReason,
          },
        );
        if (isDiscarded) photoIndexes.delete(scanId);
        return isDiscarded;
      },
    ),
    isDiscarded: vi.fn(
      async (scanId: number) =>
        scans.get(scanId)?.status === DishScanStatus.DISCARDED,
    ),
  };
  return { queue, scans, photoIndexes, aliveDishIds };
};

const buildStorage = () => {
  const files = new Map<string, { body: Buffer; contentType: string }>();
  const storage = {
    put: vi.fn(async (key: string, body: Buffer, contentType: string) => {
      files.set(key, { body, contentType });
    }),
    read: vi.fn(async (key: string) => {
      const file = files.get(key);
      if (!file) throw new Error(`ENOENT: ${key}`);
      return file.body;
    }),
    deletePrefix: vi.fn(async (prefix: string) => {
      [...files.keys()]
        .filter((key) => key.startsWith(`${prefix}/`))
        .forEach((key) => files.delete(key));
    }),
    exists: vi.fn(async (key: string) => files.has(key)),
    getPublicUrl: (key: string) => `https://files.test/${key}`,
    isPublicUrl: () => false,
  };
  return { storage, files };
};

describe('DishScanPipeline (fake provider, mocked time)', () => {
  let pipeline: DishScanPipeline;
  let provider: FakePhotogrammetryProvider;
  let queueState: ReturnType<typeof buildQueue>;
  let storageState: ReturnType<typeof buildStorage>;
  const optimizer = {
    optimize: vi.fn(async (_glb: Buffer, _diameter: number) => OPTIMIZED_GLB),
  };
  const usdzConverter = { convert: vi.fn(async (_glb: Buffer) => USDZ) };

  const compile = async (fakeOptions: Partial<FakeProviderOptions> = {}) => {
    provider = new FakePhotogrammetryProvider({
      shouldFailJobs: false,
      downloadFailures: 0,
      modelPath: DEFAULT_FAKE_MODEL_PATH,
      ...fakeOptions,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishScanPipeline,
        { provide: DishScanQueueRepository, useValue: queueState.queue },
        { provide: PhotogrammetryProvider, useValue: provider },
        { provide: FileStorage, useValue: storageState.storage },
        { provide: ModelOptimizer, useValue: optimizer },
        { provide: UsdzConverter, useValue: usdzConverter },
      ],
    }).compile();
    pipeline = moduleRef.get(DishScanPipeline);
  };

  // A submitted scan whose photos were uploaded (rows and files).
  const givenQueuedScan = (
    fields: Partial<DishScan> = {},
    photos: number = DISH_SCAN_LIMITS.MIN_PHOTOS,
  ): DishScan => {
    const scan = Object.assign(new DishScan(), {
      id: queueState.scans.size + 1,
      uuid: uuidv4(),
      dishId: DISH_ID,
      status: DishScanStatus.QUEUED,
      provider: 'kiri',
      providerJobId: null,
      plateDiameterCm: PLATE_DIAMETER_CM,
      attempts: 0,
      nextAttemptAt: new Date(),
      processingStartedAt: null,
      providerProgress: null,
      updatedAt: new Date(),
      ...fields,
    });
    queueState.scans.set(scan.id, scan);
    const indexes = Array.from({ length: photos }, (_, index) => index);
    queueState.photoIndexes.set(scan.id, indexes);
    indexes.forEach((index) =>
      storageState.files.set(`scans/${scan.uuid}/photos/${index}.jpg`, {
        body: Buffer.from([index]),
        contentType: 'image/jpeg',
      }),
    );
    return scan;
  };

  // What the worker does on a tick: run the scan if it is due (a claimed copy).
  const runIfDue = async (scan: DishScan): Promise<boolean> => {
    const current = queueState.scans.get(scan.id) as DishScan;
    const isDue =
      (WORKER_DISH_SCAN_STATUSES as readonly DishScanStatus[]).includes(
        current.status,
      ) &&
      (current.nextAttemptAt === null ||
        current.nextAttemptAt.getTime() <= Date.now());
    if (isDue) await pipeline.run(structuredClone(current));
    return isDue;
  };

  const advance = (ms: number): void => {
    vi.setSystemTime(Date.now() + ms);
  };

  // Runs every due step until the scan leaves the worker, advancing the clock.
  const runToEnd = async (scan: DishScan, maxTicks = 50): Promise<DishScan> => {
    for (let tick = 0; tick < maxTicks; tick++) {
      const current = queueState.scans.get(scan.id) as DishScan;
      if (
        !(WORKER_DISH_SCAN_STATUSES as readonly DishScanStatus[]).includes(
          current.status,
        )
      )
        return current;
      if (!(await runIfDue(scan))) advance(DISH_SCAN_WORKER.TICK_MS);
    }
    throw new Error('The scan never left the worker');
  };

  const photoFilesOf = (scan: DishScan): string[] =>
    [...storageState.files.keys()].filter((key) =>
      key.startsWith(`scans/${scan.uuid}/photos/`),
    );

  const scanOf = (scan: DishScan): DishScan =>
    queueState.scans.get(scan.id) as DishScan;

  beforeEach(async () => {
    vi.useFakeTimers({ now: START, toFake: ['Date'] });
    vi.clearAllMocks();
    queueState = buildQueue();
    storageState = buildStorage();
    await compile();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('takes a queued scan to ready: one job, polls, model stored, photos deleted', async () => {
    const createJob = vi.spyOn(provider, 'createJob');
    const scan = givenQueuedScan();
    const stages: number[] = [getScanStage(scanOf(scan))];

    await runIfDue(scan);
    stages.push(getScanStage(scanOf(scan)));
    expect(scanOf(scan)).toMatchObject({
      status: DishScanStatus.PROCESSING,
      provider: 'fake',
      attempts: 0,
    });
    expect(scanOf(scan).nextAttemptAt?.getTime()).toBe(
      Date.now() + DISH_SCAN_WORKER.POLL_INTERVAL_MS,
    );
    expect(createJob.mock.calls[0][0]).toHaveLength(
      DISH_SCAN_LIMITS.MIN_PHOTOS,
    );

    advance(DISH_SCAN_WORKER.POLL_INTERVAL_MS);
    await runIfDue(scan);
    stages.push(getScanStage(scanOf(scan)));
    expect(scanOf(scan).status).toBe(DishScanStatus.PROCESSING);

    const ready = await runToEnd(scan);
    stages.push(getScanStage(ready));

    expect(stages).toEqual([1, 2, 3, 5]);
    expect(ready).toMatchObject({
      status: DishScanStatus.READY,
      glbKey: `scans/${scan.uuid}/model.glb`,
      usdzKey: `scans/${scan.uuid}/model.usdz`,
      sizeBytes: OPTIMIZED_GLB.length,
      failureReason: null,
      attempts: 0,
    });
    expect(storageState.files.get(`scans/${scan.uuid}/model.glb`)).toEqual({
      body: OPTIMIZED_GLB,
      contentType: MODEL_CONTENT_TYPES.glb,
    });
    expect(storageState.files.get(`scans/${scan.uuid}/model.usdz`)).toEqual({
      body: USDZ,
      contentType: MODEL_CONTENT_TYPES.usdz,
    });
    expect(photoFilesOf(scan)).toEqual([]);
    expect(createJob).toHaveBeenCalledTimes(1);
  });

  it('optimizes the downloaded model to the plate diameter and converts the optimized one', async () => {
    const scan = givenQueuedScan();

    await runToEnd(scan);

    const fixture = await readFile(resolve(DEFAULT_FAKE_MODEL_PATH));
    const [downloaded, plateDiameterCm] = optimizer.optimize.mock.calls[0];
    // Buffer.equals: a deep toEqual over 600 KB is far too slow.
    expect(downloaded.equals(fixture)).toBe(true);
    expect(plateDiameterCm).toBe(PLATE_DIAMETER_CM);
    expect(usdzConverter.convert).toHaveBeenCalledWith(OPTIMIZED_GLB);
  });

  it('fails the scan with the Spanish reason when the provider job fails, and deletes the photos', async () => {
    await compile({ shouldFailJobs: true });
    const scan = givenQueuedScan();

    const failed = await runToEnd(scan);

    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
      lockedUntil: null,
      nextAttemptAt: null,
    });
    expect(photoFilesOf(scan)).toEqual([]);
    expect(storageState.files.has(`scans/${scan.uuid}/model.glb`)).toBe(false);
  });

  it('retries a failed download without creating a second job', async () => {
    await compile({ downloadFailures: 2 });
    const createJob = vi.spyOn(provider, 'createJob');
    const scan = givenQueuedScan();

    const ready = await runToEnd(scan);

    expect(ready.status).toBe(DishScanStatus.READY);
    expect(createJob).toHaveBeenCalledTimes(1);
    expect(
      queueState.queue.scheduleRetry.mock.calls.map(([, status, attempts]) => [
        status,
        attempts,
      ]),
    ).toEqual([
      [DishScanStatus.OPTIMIZING, 1],
      [DishScanStatus.OPTIMIZING, 2],
    ]);
  });

  it('backs off between attempts', async () => {
    await compile({ downloadFailures: 1 });
    const scan = givenQueuedScan({
      status: DishScanStatus.OPTIMIZING,
      providerJobId: `fake-${START.getTime()}-job`,
    });

    await runIfDue(scan);

    expect(scanOf(scan)).toMatchObject({
      status: DishScanStatus.OPTIMIZING,
      attempts: 1,
    });
    expect(scanOf(scan).nextAttemptAt?.getTime()).toBe(
      Date.now() + DISH_SCAN_WORKER.RETRY_BASE_DELAY_MS,
    );
    expect(await runIfDue(scan)).toBe(false);
  });

  it('fails with the step reason after 5 failed downloads, still with a single job', async () => {
    await compile({ downloadFailures: 10 });
    const createJob = vi.spyOn(provider, 'createJob');
    const scan = givenQueuedScan();

    const failed = await runToEnd(scan);

    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
    });
    expect(queueState.queue.scheduleRetry).toHaveBeenCalledTimes(
      DISH_SCAN_WORKER.MAX_ATTEMPTS_PER_STEP - 1,
    );
    expect(createJob).toHaveBeenCalledTimes(1);
  });

  it('fails instead of retrying when the job was created but could not be recorded', async () => {
    const createJob = vi.spyOn(provider, 'createJob');
    queueState.queue.markProcessing.mockRejectedValueOnce(
      new Error('connection reset'),
    );
    const scan = givenQueuedScan();

    const failed = await runToEnd(scan);

    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
    });
    expect(createJob).toHaveBeenCalledTimes(1);
  });

  it('retries a create the provider marks retryable (the connection never opened) and fails a final one (no credits)', async () => {
    const createJob = vi.spyOn(provider, 'createJob');
    createJob
      .mockRejectedValueOnce(
        new PhotogrammetryError(
          'ECONNREFUSED',
          true,
          DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
        ),
      )
      .mockRejectedValueOnce(
        new PhotogrammetryError(
          '403',
          false,
          DISH_SCAN_FAILURE_REASONS.NO_CREDITS,
        ),
      );
    const scan = givenQueuedScan();

    await runIfDue(scan);
    expect(scanOf(scan)).toMatchObject({
      status: DishScanStatus.QUEUED,
      attempts: 1,
    });

    const failed = await runToEnd(scan);
    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.NO_CREDITS,
    });
  });

  it('fails with "KIRI tardó demasiado" after 2 hours of processing, without polling', async () => {
    const getJob = vi.spyOn(provider, 'getJob');
    const scan = givenQueuedScan({
      status: DishScanStatus.PROCESSING,
      providerJobId: 'kiri-serialize',
      processingStartedAt: new Date(START.getTime() - TWO_HOURS_MS - 1_000),
    });

    await runIfDue(scan);

    expect(scanOf(scan)).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_TIMEOUT,
    });
    expect(DISH_SCAN_FAILURE_REASONS.PROVIDER_TIMEOUT).toBe(
      'KIRI tardó demasiado',
    );
    expect(getJob).not.toHaveBeenCalled();
  });

  it('keeps polling just before the 2 hours', async () => {
    const scan = givenQueuedScan({
      status: DishScanStatus.PROCESSING,
      providerJobId: `fake-${START.getTime()}-job`,
      processingStartedAt: new Date(START.getTime() - TWO_HOURS_MS + 60_000),
    });

    await runIfDue(scan);

    expect(scanOf(scan).status).toBe(DishScanStatus.PROCESSING);
  });

  it('fails at once on a model error that would repeat (too large), with its reason', async () => {
    optimizer.optimize.mockRejectedValueOnce(
      new ModelProcessingError('MODEL_TOO_LARGE', 'no budget step fits'),
    );
    const scan = givenQueuedScan();

    const failed = await runToEnd(scan);

    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_TOO_LARGE,
    });
    expect(queueState.queue.scheduleRetry).not.toHaveBeenCalled();
  });

  it('retries a crashed model worker and fails with "No pudimos preparar el modelo 3D" after 5 attempts', async () => {
    optimizer.optimize.mockRejectedValue(
      new ModelProcessingError('WORKER_FAILED', 'optimize: timed out'),
    );
    const scan = givenQueuedScan();

    const failed = await runToEnd(scan);

    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING,
    });
    expect(failed.failureReason).toMatch(/^No pudimos preparar el modelo 3D/);
    expect(optimizer.optimize).toHaveBeenCalledTimes(
      DISH_SCAN_WORKER.MAX_ATTEMPTS_PER_STEP,
    );
    optimizer.optimize.mockReset().mockResolvedValue(OPTIMIZED_GLB);
  });

  it('fails a scan whose photos are missing without calling the provider', async () => {
    const createJob = vi.spyOn(provider, 'createJob');
    const scan = givenQueuedScan({}, DISH_SCAN_LIMITS.MIN_PHOTOS - 1);

    const failed = await runToEnd(scan);

    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.PHOTOS_MISSING,
    });
    expect(createJob).not.toHaveBeenCalled();
  });

  it.each([
    [
      'an upload answered 502 (unconfirmed)',
      DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
    ],
    ['a 429 on the upload', DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE],
  ])(
    'never sends the photos twice: %s fails the scan at once with one job request',
    async (_case, failureReason) => {
      const createJob = vi
        .spyOn(provider, 'createJob')
        .mockRejectedValue(new PhotogrammetryError('sent', false, failureReason));
      const scan = givenQueuedScan();

      const failed = await runToEnd(scan);

      expect(failed).toMatchObject({
        status: DishScanStatus.FAILED,
        failureReason,
      });
      expect(createJob).toHaveBeenCalledTimes(1);
      expect(queueState.queue.scheduleRetry).not.toHaveBeenCalled();
    },
  );

  it('fails an unexpected (unclassified) upload error as unconfirmed, without a retry', async () => {
    const createJob = vi
      .spyOn(provider, 'createJob')
      .mockRejectedValue(new TypeError('socket hang up'));
    const scan = givenQueuedScan();

    const failed = await runToEnd(scan);

    expect(failed).toMatchObject({
      status: DishScanStatus.FAILED,
      failureReason: DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
    });
    expect(createJob).toHaveBeenCalledTimes(1);
  });

  it.each([
    DishScanStatus.QUEUED,
    DishScanStatus.PROCESSING,
    DishScanStatus.OPTIMIZING,
  ])(
    'discards a %s scan whose dish (or category) was deleted, without calling the provider',
    async (status) => {
      const createJob = vi.spyOn(provider, 'createJob');
      const getJob = vi.spyOn(provider, 'getJob');
      const downloadModel = vi.spyOn(provider, 'downloadModel');
      queueState.aliveDishIds.clear();
      const scan = givenQueuedScan({
        status,
        providerJobId: status === DishScanStatus.QUEUED ? null : 'job-1',
      });

      await runIfDue(scan);

      expect(scanOf(scan)).toMatchObject({
        status: DishScanStatus.DISCARDED,
        failureReason: DISH_SCAN_FAILURE_REASONS.DISH_DELETED,
      });
      expect(createJob).not.toHaveBeenCalled();
      expect(getJob).not.toHaveBeenCalled();
      expect(downloadModel).not.toHaveBeenCalled();
      expect(photoFilesOf(scan)).toEqual([]);
    },
  );

  it('never applies a scan discarded while its model was being built, and deletes the stored model', async () => {
    const scan = givenQueuedScan({
      status: DishScanStatus.OPTIMIZING,
      providerJobId: `fake-${START.getTime()}-job`,
    });
    // The owner deletes the dish while the optimizer runs
    optimizer.optimize.mockImplementationOnce(async () => {
      scanOf(scan).status = DishScanStatus.DISCARDED;
      return OPTIMIZED_GLB;
    });

    await runIfDue(scan);

    expect(scanOf(scan).status).toBe(DishScanStatus.DISCARDED);
    expect(scanOf(scan).glbKey ?? null).toBeNull();
    expect(
      [...storageState.files.keys()].filter((key) =>
        key.startsWith(`scans/${scan.uuid}/`),
      ),
    ).toEqual([]);
  });

  it('leaves a scan another worker already moved on untouched (stale claim)', async () => {
    const scan = givenQueuedScan({
      status: DishScanStatus.OPTIMIZING,
      providerJobId: `fake-${START.getTime()}-job`,
    });
    const staleCopy = structuredClone(scanOf(scan));
    Object.assign(scanOf(scan), {
      status: DishScanStatus.READY,
      glbKey: 'scans/other/model.glb',
    });

    await pipeline.run(staleCopy);

    expect(scanOf(scan)).toMatchObject({
      status: DishScanStatus.READY,
      glbKey: 'scans/other/model.glb',
    });
    expect(photoFilesOf(scan)).toHaveLength(DISH_SCAN_LIMITS.MIN_PHOTOS);
  });
});
