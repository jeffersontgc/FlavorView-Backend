import type { NestExpressApplication } from '@nestjs/platform-express';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { DishScanPhoto } from '../src/dish-scans/dish-scan-photos.entity.js';
import { DishScan } from '../src/dish-scans/dish-scans.entity.js';
import { Dish } from '../src/dishes/entity/dishes.entity.js';
import { DishScanQueueRepository } from '../src/dish-scans/worker/dish-scan-queue.repository.js';
import { DishScanWorker } from '../src/dish-scans/worker/dish-scan.worker.js';
import { ModelOptimizer } from '../src/model-processing/model-optimizer.js';
import { UsdzConverter } from '../src/model-processing/usdz-converter.js';
import { PhotogrammetryProvider } from '../src/photogrammetry/photogrammetry-provider.js';
import {
  DEFAULT_FAKE_MODEL_PATH,
  photogrammetryConfig,
  type PhotogrammetryConfig,
} from '../src/photogrammetry/photogrammetry.config.js';
import {
  DISH_SCAN_FAILURE_REASONS,
  DISH_SCAN_LIMITS,
  FAKE_PHOTOGRAMMETRY,
  KIRI_WEBHOOK_PATH,
} from '../src/utils/constants.js';
import { DishScanStatus } from '../src/utils/enums/dish-scans.js';
import { createE2eApp, gql, resetE2eState, signIn } from './support/e2e-app.js';
import {
  addScanPhotoRows,
  createCategory,
  createDish,
  createRestaurantWithOwner,
  createScan,
  findScan,
} from './support/e2e-database.js';
import { E2E_FILES_BASE_URL, E2E_STORAGE_DIR } from './support/e2e-env.js';

const WEBHOOK_SECRET = 'e2e-webhook-secret-0123456789-abcdefghij';
const OPTIMIZED_GLB = Buffer.from('optimized glb');
const USDZ = Buffer.from('usdz package');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01]);
const DUE_SCANS = 6;
const CLAIM_BATCH = 3;
const SECONDS_AGO_DUE = 5;

const byNumber = (left: number, right: number): number => left - right;

const buildConfig = (
  overrides: Partial<PhotogrammetryConfig> = {},
): PhotogrammetryConfig => ({
  provider: 'fake',
  kiriApiKey: '',
  webhook: {
    isEnabled: true,
    publicApiUrl: 'https://api.e2e.test',
    secret: WEBHOOK_SECRET,
  },
  fake: {
    shouldFailJobs: false,
    downloadFailures: 0,
    modelPath: DEFAULT_FAKE_MODEL_PATH,
  },
  isWorkerEnabled: true,
  workerClaimBatchSize: CLAIM_BATCH,
  ...overrides,
});

// Model processing is covered by its own specs; here it only has to answer.
const withWorkerSetup =
  (config: PhotogrammetryConfig) =>
  (builder: TestingModuleBuilder): TestingModuleBuilder =>
    builder
      .overrideProvider(photogrammetryConfig.KEY)
      .useValue(config)
      .overrideProvider(ModelOptimizer)
      .useValue({ optimize: async () => OPTIMIZED_GLB })
      .overrideProvider(UsdzConverter)
      .useValue({ convert: async () => USDZ });

// The tests tick the worker by hand: its 5 s timer must not claim scans behind their back.
const stopScheduledTicks = (instance: NestExpressApplication): void => {
  const registry = instance.get(SchedulerRegistry);
  registry.getIntervals().forEach((name) => registry.deleteInterval(name));
};

describe('Dish scan worker and KIRI webhook (e2e)', () => {
  let app: NestExpressApplication;
  // A second API process (its own pool, worker and provider) on the same database.
  let otherProcess: NestExpressApplication;
  // An API without a public URL: the webhook is off.
  let pollingOnly: NestExpressApplication;
  let dataSource: DataSource;
  let queue: DishScanQueueRepository;

  const secondsAgo = (seconds: number): Date =>
    new Date(Date.now() - seconds * 1000);

  // A submitted scan with its photo rows and files, as the upload leaves them.
  const givenQueuedScan = async (
    restaurantId: number,
    categoryId: number,
    fields: Partial<DishScan> = {},
  ) => {
    const dish = await createDish(dataSource, categoryId, {
      arSlotConsumedAt: new Date(),
    });
    const scan = await createScan(dataSource, dish, restaurantId, {
      status: DishScanStatus.QUEUED,
      submittedAt: new Date(),
      nextAttemptAt: secondsAgo(SECONDS_AGO_DUE),
      ...fields,
    });
    await addScanPhotoRows(dataSource, scan, DISH_SCAN_LIMITS.MIN_PHOTOS);
    for (let index = 0; index < DISH_SCAN_LIMITS.MIN_PHOTOS; index++) {
      const path = join(
        E2E_STORAGE_DIR,
        'scans',
        scan.uuid,
        'photos',
        `${index}.jpg`,
      );
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JPEG);
    }
    return scan;
  };

  const givenRestaurant = async () => {
    const owner = await createRestaurantWithOwner(dataSource);
    const category = await createCategory(dataSource, owner.restaurant.id);
    return { ...owner, categoryId: category.id };
  };

  beforeAll(async () => {
    app = await createE2eApp(withWorkerSetup(buildConfig()));
    otherProcess = await createE2eApp(withWorkerSetup(buildConfig()));
    pollingOnly = await createE2eApp();
    [app, otherProcess].forEach(stopScheduledTicks);
    dataSource = app.get(DataSource);
    queue = app.get(DishScanQueueRepository);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await resetE2eState(app);
  });

  // Closed together at the end: closing one Nest app mid-file breaks the others' connections.
  afterAll(async () => {
    await Promise.all([pollingOnly.close(), otherProcess.close()]);
    await app.close();
  });

  describe('claim', () => {
    it('hands each due scan to only one of two workers claiming at once', async () => {
      const { restaurant, categoryId } = await givenRestaurant();
      const scans = [];
      for (let i = 0; i < DUE_SCANS; i++)
        scans.push(await givenQueuedScan(restaurant.id, categoryId));

      const [first, second] = await Promise.all([
        queue.claimDueScans(CLAIM_BATCH, 'fake'),
        queue.claimDueScans(CLAIM_BATCH, 'fake'),
      ]);

      const firstIds = first.map((scan) => scan.id);
      const secondIds = second.map((scan) => scan.id);
      expect(firstIds.filter((id) => secondIds.includes(id))).toEqual([]);
      expect([...firstIds, ...secondIds].sort(byNumber)).toEqual(
        scans.map((scan) => scan.id).sort(byNumber),
      );
      // Leased: claimed again by nobody until the lock expires.
      expect(await queue.claimDueScans(CLAIM_BATCH, 'fake')).toEqual([]);
    });

    it('skips scans that are not due, locked, finished, deleted, of another provider job, or row-locked elsewhere', async () => {
      const { restaurant, categoryId } = await givenRestaurant();
      const due = await givenQueuedScan(restaurant.id, categoryId);
      const queuedForAnyProvider = await givenQueuedScan(
        restaurant.id,
        categoryId,
        { provider: 'kiri' },
      );
      await givenQueuedScan(restaurant.id, categoryId, {
        nextAttemptAt: new Date(Date.now() + 60_000),
      });
      await givenQueuedScan(restaurant.id, categoryId, {
        lockedUntil: new Date(Date.now() + 60_000),
      });
      await givenQueuedScan(restaurant.id, categoryId, {
        status: DishScanStatus.READY,
      });
      await givenQueuedScan(restaurant.id, categoryId, {
        deletedAt: new Date(),
      });
      await givenQueuedScan(restaurant.id, categoryId, {
        status: DishScanStatus.PROCESSING,
        provider: 'kiri',
        providerJobId: 'kiri-serialize',
      });
      const rowLocked = await givenQueuedScan(restaurant.id, categoryId);

      const runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await runner.query(
          'SELECT "id" FROM "dish_scans" WHERE "id" = $1 FOR UPDATE',
          [rowLocked.id],
        );

        const claimed = await queue.claimDueScans(10, 'fake');

        expect(claimed.map((scan) => scan.id).sort(byNumber)).toEqual(
          [due.id, queuedForAnyProvider.id].sort(byNumber),
        );
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });

    it('sends each scan to the provider once when two worker processes tick at once', async () => {
      const { restaurant, categoryId } = await givenRestaurant();
      for (let i = 0; i < CLAIM_BATCH; i++)
        await givenQueuedScan(restaurant.id, categoryId);
      const createJobSpies = [app, otherProcess].map((instance) =>
        vi.spyOn(instance.get(PhotogrammetryProvider), 'createJob'),
      );

      await Promise.all([
        app.get(DishScanWorker).tick(),
        otherProcess.get(DishScanWorker).tick(),
      ]);

      const totalCreateJobs = createJobSpies.reduce(
        (total, spy) => total + spy.mock.calls.length,
        0,
      );
      expect(totalCreateJobs).toBe(CLAIM_BATCH);
      const scans = await dataSource.getRepository(DishScan).find();
      expect(scans.map((scan) => scan.status)).toEqual(
        Array(CLAIM_BATCH).fill(DishScanStatus.PROCESSING),
      );
      expect(new Set(scans.map((scan) => scan.providerJobId)).size).toBe(
        CLAIM_BATCH,
      );
    });
  });

  describe('pipeline with the fake provider', () => {
    it('takes a queued scan to ready: job, poll, model stored, photos deleted', async () => {
      const { restaurant, categoryId, email } = await givenRestaurant();
      const scan = await givenQueuedScan(restaurant.id, categoryId);
      const worker = app.get(DishScanWorker);

      await worker.tick();
      const processing = await findScan(dataSource, scan.uuid);
      expect(processing).toMatchObject({
        status: DishScanStatus.PROCESSING,
        provider: 'fake',
        attempts: 0,
      });
      // The fake job reports "done" once its processing time has passed.
      const finishedJobId = `${FAKE_PHOTOGRAMMETRY.JOB_ID_PREFIX}-${Date.now() - FAKE_PHOTOGRAMMETRY.PROCESSING_MS}-x`;
      await dataSource
        .getRepository(DishScan)
        .update(
          { id: scan.id },
          {
            providerJobId: finishedJobId,
            nextAttemptAt: secondsAgo(SECONDS_AGO_DUE),
          },
        );

      await worker.tick();
      expect((await findScan(dataSource, scan.uuid)).status).toBe(
        DishScanStatus.OPTIMIZING,
      );
      await worker.tick();

      const ready = await findScan(dataSource, scan.uuid);
      expect(ready).toMatchObject({
        status: DishScanStatus.READY,
        glbKey: `scans/${scan.uuid}/model.glb`,
        usdzKey: `scans/${scan.uuid}/model.usdz`,
        sizeBytes: OPTIMIZED_GLB.length,
        failureReason: null,
        lockedUntil: null,
      });
      expect(
        await readFile(join(E2E_STORAGE_DIR, ready.glbKey as string)),
      ).toEqual(OPTIMIZED_GLB);
      expect(
        await readFile(join(E2E_STORAGE_DIR, ready.usdzKey as string)),
      ).toEqual(USDZ);
      expect(
        existsSync(join(E2E_STORAGE_DIR, 'scans', scan.uuid, 'photos')),
      ).toBe(false);
      expect(
        await dataSource
          .getRepository(DishScanPhoto)
          .countBy({ scanId: scan.id }),
      ).toBe(0);
      const owned = await gql(
        app,
        await signIn(app, email),
        'query($uuid: String!) { myDishScan(uuid: $uuid) { status stage glbUrl } }',
        {
          uuid: scan.uuid,
        },
      );
      expect(owned.data?.myDishScan).toEqual({
        status: 'READY',
        stage: 5,
        glbUrl: `${E2E_FILES_BASE_URL}/scans/${scan.uuid}/model.glb`,
      });
    });

    it('fails the scan with a Spanish reason when the provider job fails, keeping the dish slot', async () => {
      const { restaurant, categoryId } = await givenRestaurant();
      const scan = await givenQueuedScan(restaurant.id, categoryId);
      const worker = app.get(DishScanWorker);
      await worker.tick();
      await dataSource
        .getRepository(DishScan)
        .update(
          { id: scan.id },
          { nextAttemptAt: secondsAgo(SECONDS_AGO_DUE) },
        );
      vi.spyOn(app.get(PhotogrammetryProvider), 'getJob').mockResolvedValue({
        state: 'failed',
        failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
      });

      await worker.tick();

      expect(await findScan(dataSource, scan.uuid)).toMatchObject({
        status: DishScanStatus.FAILED,
        failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
        lockedUntil: null,
      });
      expect(
        (
          await dataSource
            .getRepository(Dish)
            .findOneByOrFail({ id: scan.dishId })
        ).arSlotConsumedAt,
      ).not.toBeNull();
      expect(
        await dataSource
          .getRepository(DishScanPhoto)
          .countBy({ scanId: scan.id }),
      ).toBe(0);
      expect(
        existsSync(join(E2E_STORAGE_DIR, 'scans', scan.uuid, 'photos')),
      ).toBe(false);
    });

    it.each([
      ['dish', 'dishes', (scan: DishScan) => scan.dishId],
      [
        'category',
        'categories',
        (_scan: DishScan, categoryId: number) => categoryId,
      ],
    ] as const)(
      'discards a queued scan whose %s was deleted, without calling the provider, and deletes its photos',
      async (_case, table, idOf) => {
        const { restaurant, categoryId } = await givenRestaurant();
        const scan = await givenQueuedScan(restaurant.id, categoryId);
        const createJob = vi.spyOn(
          app.get(PhotogrammetryProvider),
          'createJob',
        );
        await dataSource.query(
          `UPDATE "${table}" SET "deleted_at" = now() WHERE "id" = $1`,
          [idOf(scan, categoryId)],
        );

        await app.get(DishScanWorker).tick();

        expect(await findScan(dataSource, scan.uuid)).toMatchObject({
          status: DishScanStatus.DISCARDED,
          failureReason: DISH_SCAN_FAILURE_REASONS.DISH_DELETED,
          lockedUntil: null,
        });
        expect(createJob).not.toHaveBeenCalled();
        expect(existsSync(join(E2E_STORAGE_DIR, 'scans', scan.uuid))).toBe(
          false,
        );
        expect(
          await dataSource
            .getRepository(DishScanPhoto)
            .countBy({ scanId: scan.id }),
        ).toBe(0);
      },
    );

    it('never applies a scan discarded while it was processing at KIRI', async () => {
      const { restaurant, categoryId } = await givenRestaurant();
      const scan = await givenQueuedScan(restaurant.id, categoryId);
      const worker = app.get(DishScanWorker);
      await worker.tick();
      expect((await findScan(dataSource, scan.uuid)).status).toBe(
        DishScanStatus.PROCESSING,
      );
      // The owner deletes the dish: the scan is discarded at once
      await dataSource
        .getRepository(DishScan)
        .update(
          { id: scan.id },
          {
            status: DishScanStatus.DISCARDED,
            nextAttemptAt: secondsAgo(SECONDS_AGO_DUE),
          },
        );
      const getJob = vi.spyOn(app.get(PhotogrammetryProvider), 'getJob');

      await worker.tick();

      expect((await findScan(dataSource, scan.uuid)).status).toBe(
        DishScanStatus.DISCARDED,
      );
      expect(getJob).not.toHaveBeenCalled();
    });

    it('a lease that expires mid-optimize lets another worker finish exactly once', async () => {
      const { restaurant, categoryId } = await givenRestaurant();
      const finishedJobId = `${FAKE_PHOTOGRAMMETRY.JOB_ID_PREFIX}-${Date.now() - FAKE_PHOTOGRAMMETRY.PROCESSING_MS}-x`;
      const scan = await givenQueuedScan(restaurant.id, categoryId, {
        status: DishScanStatus.OPTIMIZING,
        provider: 'fake',
        providerJobId: finishedJobId,
      });
      let releaseSlowOptimizer: (glb: Buffer) => void = () => undefined;
      const slowOptimize = vi
        .spyOn(app.get(ModelOptimizer), 'optimize')
        .mockImplementationOnce(
          () =>
            new Promise<Buffer>((resolve) => {
              releaseSlowOptimizer = resolve;
            }),
        );
      const markReady = vi.spyOn(queue, 'markReady');
      const otherMarkReady = vi.spyOn(
        otherProcess.get(DishScanQueueRepository),
        'markReady',
      );

      const slowTick = app.get(DishScanWorker).tick();
      await vi.waitFor(() => expect(slowOptimize).toHaveBeenCalled());
      // The first worker's lease runs out while its optimizer is still busy
      await dataSource.query(
        `UPDATE "dish_scans" SET "locked_until" = now() - interval '1 second' WHERE "id" = $1`,
        [scan.id],
      );
      await otherProcess.get(DishScanWorker).tick();
      releaseSlowOptimizer(OPTIMIZED_GLB);
      await slowTick;

      const ready = await findScan(dataSource, scan.uuid);
      expect(ready).toMatchObject({
        status: DishScanStatus.READY,
        glbKey: `scans/${scan.uuid}/model.glb`,
      });
      expect(await otherMarkReady.mock.results[0]?.value).toBe(true);
      expect(await markReady.mock.results[0]?.value).toBe(false);
      // The late worker leaves the winner's model in place
      expect(
        await readFile(join(E2E_STORAGE_DIR, ready.glbKey as string)),
      ).toEqual(OPTIMIZED_GLB);
      expect(
        await readFile(join(E2E_STORAGE_DIR, ready.usdzKey as string)),
      ).toEqual(USDZ);
    });
  });

  describe('POST /webhooks/kiri/:secret', () => {
    const notify = (secret: string, body: unknown, target = app) =>
      request(target.getHttpServer())
        .post(`/${KIRI_WEBHOOK_PATH}/${secret}`)
        .send(body as object);

    const givenProcessingScan = async (jobId: string) => {
      const { restaurant, categoryId } = await givenRestaurant();
      return givenQueuedScan(restaurant.id, categoryId, {
        status: DishScanStatus.PROCESSING,
        provider: 'kiri',
        providerJobId: jobId,
        nextAttemptAt: new Date(Date.now() + 15 * 60_000),
      });
    };

    it('answers 401 to a wrong secret and changes nothing', async () => {
      const scan = await givenProcessingScan('job-1');

      const response = await notify('wrong-secret', {
        serialize: 'job-1',
        status: 2,
      });

      expect(response.status).toBe(401);
      expect(
        (await findScan(dataSource, scan.uuid)).nextAttemptAt?.getTime(),
      ).toBeGreaterThan(Date.now());
    });

    it('makes the scan of the notified job due now with the right secret', async () => {
      const scan = await givenProcessingScan('job-2');

      const response = await notify(WEBHOOK_SECRET, {
        serialize: 'job-2',
        status: 2,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ received: true });
      expect(
        (await findScan(dataSource, scan.uuid)).nextAttemptAt?.getTime(),
      ).toBeLessThanOrEqual(Date.now());
      // Only due: the worker does the work.
      expect((await findScan(dataSource, scan.uuid)).status).toBe(
        DishScanStatus.PROCESSING,
      );
    });

    it.each([
      ['an unknown job', { serialize: 'nobody', status: 2 }],
      ['no serialize', { status: 2 }],
      [
        'extra fields',
        { serialize: 'nobody', status: 2, extra: { nested: true } },
      ],
      ['a non-object body', ['serialize']],
    ])('answers 200 to %s, so KIRI stops retrying', async (_case, body) => {
      expect((await notify(WEBHOOK_SECRET, body)).status).toBe(200);
    });

    it('answers 404 when the API has no public URL (polling only)', async () => {
      expect(
        (await notify(WEBHOOK_SECRET, { serialize: 'job-3' }, pollingOnly))
          .status,
      ).toBe(404);
    });
  });
});
