import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import request from 'supertest';
import { DataSource, IsNull, Not } from 'typeorm';
import { Category } from '../src/categories/categories.entity.js';
import { DishScanPhoto } from '../src/dish-scans/dish-scan-photos.entity.js';
import { DishScan } from '../src/dish-scans/dish-scans.entity.js';
import { Dish } from '../src/dishes/entity/dishes.entity.js';
import { RestaurantConfig } from '../src/restaurant-configs/restaurant-configs.entity.js';
import { Restaurant } from '../src/restaurants/restaurants.entity.js';
import { DishScanStatus } from '../src/utils/enums/dish-scans.js';
import {
  createE2eApp,
  errorCodeOf,
  gql,
  resetE2eState,
  signIn,
  type GraphQLResult,
} from './support/e2e-app.js';
import {
  addScanPhotoRows,
  createCategory,
  createDish,
  createRestaurantWithOwner,
  createScan,
  findDish,
  findScan,
  type RestaurantOptions,
} from './support/e2e-database.js';
import { E2E_FILES_BASE_URL, E2E_STORAGE_DIR } from './support/e2e-env.js';

const SCAN_FIELDS =
  'uuid status photosCount coverage plateDiameterCm submittedAt glbUrl usdzUrl stage';
const START = `mutation($dishUuid: String!) { startDishScan(dishUuid: $dishUuid) { ${SCAN_FIELDS} } }`;
const SUBMIT = `mutation($uuid: String!, $args: SubmitDishScanInput!) { submitDishScan(uuid: $uuid, args: $args) { ${SCAN_FIELDS} } }`;
const APPLY = `mutation($uuid: String!) { applyDishScan(uuid: $uuid) { ${SCAN_FIELDS} } }`;
const DISCARD = `mutation($uuid: String!) { discardDishScan(uuid: $uuid) { ${SCAN_FIELDS} } }`;
const MY_SCAN = `query($uuid: String!) { myDishScan(uuid: $uuid) { ${SCAN_FIELDS} } }`;
const MY_SCANS = `query($dishUuid: String!) { myDishScans(dishUuid: $dishUuid) { uuid } }`;
const MY_DISH =
  'query($uuid: String!) { myDish(uuid: $uuid) { arSlotConsumed modelGlbUrl modelUsdzUrl } }';
const MY_QUOTA = '{ myArQuota { active limit used remaining } }';
const UPDATE_DISH =
  'mutation($uuid: String!, $args: UpdateDishInput!) { updateDish(uuid: $uuid, args: $args) { status } }';
const REMOVE_DISH =
  'mutation($uuid: String!) { removeDish(uuid: $uuid) { status } }';

const VALID_SUBMIT_ARGS = { plateDiameterCm: 27, coverage: 92.5 };
const JPEG_PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const MIN_PHOTOS = 20;
const CONCURRENT_CALLS = 5;

interface OwnerContext {
  restaurant: Restaurant;
  token: string;
  dish: Dish;
  categoryId: number;
}

describe('Dish scan lifecycle and AR quota (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  const givenOwner = async (
    options: RestaurantOptions = {},
  ): Promise<OwnerContext> => {
    const { restaurant, email } = await createRestaurantWithOwner(
      dataSource,
      options,
    );
    const category = await createCategory(dataSource, restaurant.id);
    const dish = await createDish(dataSource, category.id);
    return {
      restaurant,
      token: await signIn(app, email),
      dish,
      categoryId: category.id,
    };
  };

  const startScan = async (owner: OwnerContext, dish = owner.dish) => {
    const result = await gql(app, owner.token, START, { dishUuid: dish.uuid });
    if (!result.data) throw new Error(JSON.stringify(result.errors));
    return result.data.startDishScan as { uuid: string; status: string };
  };

  // A scan started through the API with the photos the submit needs.
  const givenScanReadyToSubmit = async (
    owner: OwnerContext,
    dish = owner.dish,
  ) => {
    const started = await startScan(owner, dish);
    await addScanPhotoRows(
      dataSource,
      await findScan(dataSource, started.uuid),
      MIN_PHOTOS,
    );
    return started.uuid;
  };

  const submit = (
    owner: OwnerContext,
    uuid: string,
    args: Record<string, unknown> = VALID_SUBMIT_ARGS,
  ) => gql(app, owner.token, SUBMIT, { uuid, args });

  const quotaOf = async (owner: OwnerContext) =>
    (await gql(app, owner.token, MY_QUOTA)).data?.myArQuota as {
      used: number;
      remaining: number;
    };

  // A scan sent to KIRI earlier and finished (counts against the per-dish cap).
  const givenSentScan = (
    owner: OwnerContext,
    status: DishScanStatus,
    dish = owner.dish,
    fields: Partial<DishScan> = {},
  ) =>
    createScan(dataSource, dish, owner.restaurant.id, {
      status,
      submittedAt: new Date(),
      ...fields,
    });

  const writeStoredFile = async (key: string): Promise<string> => {
    const path = join(E2E_STORAGE_DIR, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, 'x');
    return path;
  };

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    await resetE2eState(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('startDishScan', () => {
    it('creates a capturing scan, and returns the same one while it is in flight', async () => {
      const owner = await givenOwner();

      const first = await startScan(owner);
      const second = await startScan(owner);

      expect(first).toMatchObject({
        status: 'CAPTURING',
        photosCount: 0,
        stage: 1,
      });
      expect(second.uuid).toBe(first.uuid);
    });

    it('refuses with AR_INACTIVE when root has not enabled 3D dishes', async () => {
      const owner = await givenOwner({ arDishesActive: false });

      const result = await gql(app, owner.token, START, {
        dishUuid: owner.dish.uuid,
      });

      expect(errorCodeOf(result)).toBe('AR_INACTIVE');
      expect(await dataSource.getRepository(DishScan).count()).toBe(0);
    });

    it('refuses with AR_LIMIT_REACHED for a dish without a slot once the limit is used', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const slotted = await createDish(dataSource, owner.categoryId, {
        arSlotConsumedAt: new Date(),
      });

      const blocked = await gql(app, owner.token, START, {
        dishUuid: owner.dish.uuid,
      });
      // The dish that already holds the slot can still be scanned again.
      const allowed = await gql(app, owner.token, START, {
        dishUuid: slotted.uuid,
      });

      expect(errorCodeOf(blocked)).toBe('AR_LIMIT_REACHED');
      expect(allowed.data?.startDishScan.status).toBe('CAPTURING');
    });

    it('refuses with DISH_SCAN_LIMIT once 3 scans of the dish were sent, discarded ones included', async () => {
      const owner = await givenOwner();
      await givenSentScan(owner, DishScanStatus.FAILED);
      await givenSentScan(owner, DishScanStatus.DISCARDED);
      await givenSentScan(owner, DishScanStatus.READY);

      const result = await gql(app, owner.token, START, {
        dishUuid: owner.dish.uuid,
      });

      expect(errorCodeOf(result)).toBe('DISH_SCAN_LIMIT');
    });

    it('leaves exactly one active scan when started several times at once', async () => {
      const owner = await givenOwner();

      const results = await Promise.all(
        Array.from({ length: CONCURRENT_CALLS }, () =>
          gql(app, owner.token, START, { dishUuid: owner.dish.uuid }),
        ),
      );

      const uuids = new Set(
        results.map((result) => result.data?.startDishScan.uuid),
      );
      expect(results.every((result) => !result.errors)).toBe(true);
      expect(uuids.size).toBe(1);
      expect(
        await dataSource
          .getRepository(DishScan)
          .countBy({ dishId: owner.dish.id }),
      ).toBe(1);
    });
  });

  describe('submitDishScan', () => {
    it('queues the scan, consumes the dish slot and records the capture data', async () => {
      const owner = await givenOwner({ arDishesLimit: 2 });
      const uuid = await givenScanReadyToSubmit(owner);

      const result = await submit(owner, uuid);

      expect(result.data?.submitDishScan).toMatchObject({
        status: 'QUEUED',
        plateDiameterCm: 27,
        coverage: 92.5,
        stage: 1,
      });
      expect(result.data?.submitDishScan.submittedAt).not.toBeNull();
      expect(
        (await gql(app, owner.token, MY_DISH, { uuid: owner.dish.uuid })).data
          ?.myDish.arSlotConsumed,
      ).toBe(true);
      expect(await quotaOf(owner)).toMatchObject({ used: 1, remaining: 1 });
      // Due now for the worker.
      expect((await findScan(dataSource, uuid)).nextAttemptAt).not.toBeNull();
    });

    it('refuses with NOT_ENOUGH_PHOTOS under 20 photos', async () => {
      const owner = await givenOwner();
      const started = await startScan(owner);
      await addScanPhotoRows(
        dataSource,
        await findScan(dataSource, started.uuid),
        MIN_PHOTOS - 1,
      );

      const result = await submit(owner, started.uuid);

      expect(errorCodeOf(result)).toBe('NOT_ENOUGH_PHOTOS');
      expect(await findScan(dataSource, started.uuid)).toMatchObject({
        status: DishScanStatus.CAPTURING,
        submittedAt: null,
      });
    });

    it.each([
      ['a plate under 10 cm', { plateDiameterCm: 9.9, coverage: 50 }],
      ['a plate over 60 cm', { plateDiameterCm: 60.1, coverage: 50 }],
      ['a coverage over 100', { plateDiameterCm: 27, coverage: 100.5 }],
      ['a negative coverage', { plateDiameterCm: 27, coverage: -1 }],
    ])('rejects %s and leaves the scan as it was', async (_case, args) => {
      const owner = await givenOwner();
      const uuid = await givenScanReadyToSubmit(owner);

      const result = await submit(owner, uuid, args);

      expect(errorCodeOf(result)).toBe('BAD_REQUEST');
      expect((await findScan(dataSource, uuid)).submittedAt).toBeNull();
    });

    it('refuses with AR_INACTIVE when root disabled 3D dishes during the capture', async () => {
      const owner = await givenOwner();
      const uuid = await givenScanReadyToSubmit(owner);
      await dataSource
        .getRepository(RestaurantConfig)
        .update(
          { restaurantId: owner.restaurant.id },
          { arDishesActive: false },
        );

      const result = await submit(owner, uuid);

      expect(errorCodeOf(result)).toBe('AR_INACTIVE');
      expect(
        (await findDish(dataSource, owner.dish.id)).arSlotConsumedAt,
      ).toBeNull();
    });

    it('is idempotent: a second submit returns the scan unchanged and consumes no second slot', async () => {
      const owner = await givenOwner({ arDishesLimit: 5 });
      const uuid = await givenScanReadyToSubmit(owner);

      const first = await submit(owner, uuid);
      const second = await submit(owner, uuid, {
        plateDiameterCm: 40,
        coverage: 10,
      });

      expect(second.data?.submitDishScan).toEqual(first.data?.submitDishScan);
      expect(await quotaOf(owner)).toMatchObject({ used: 1 });
    });

    it('consumes one slot when the same scan is submitted several times at once', async () => {
      const owner = await givenOwner({ arDishesLimit: 5 });
      const uuid = await givenScanReadyToSubmit(owner);

      const results = await Promise.all(
        Array.from({ length: CONCURRENT_CALLS }, () => submit(owner, uuid)),
      );

      expect(
        results.every(
          (result) => result.data?.submitDishScan.status === 'QUEUED',
        ),
      ).toBe(true);
      expect(
        new Set(
          results.map((result) => result.data?.submitDishScan.submittedAt),
        ).size,
      ).toBe(1);
      expect(await quotaOf(owner)).toMatchObject({ used: 1 });
    });

    it('does not consume a second slot when a dish that has one is scanned again', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const firstUuid = await givenScanReadyToSubmit(owner);
      await submit(owner, firstUuid);
      const slotTakenAt = (await findDish(dataSource, owner.dish.id))
        .arSlotConsumedAt;
      await dataSource
        .getRepository(DishScan)
        .update({ uuid: firstUuid }, { status: DishScanStatus.READY });

      const rescanUuid = await givenScanReadyToSubmit(owner);
      const rescan = await submit(owner, rescanUuid);

      expect(rescan.data?.submitDishScan.status).toBe('QUEUED');
      expect(await quotaOf(owner)).toMatchObject({ used: 1, remaining: 0 });
      expect(
        (await findDish(dataSource, owner.dish.id)).arSlotConsumedAt,
      ).toEqual(slotTakenAt);
    });

    it('gives the last slot to only one of two dishes submitted at once', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const otherDish = await createDish(dataSource, owner.categoryId);
      const scanUuids = [
        await givenScanReadyToSubmit(owner),
        await givenScanReadyToSubmit(owner, otherDish),
      ];

      const results = await Promise.all(
        scanUuids.map((uuid) => submit(owner, uuid)),
      );

      const outcomes = results
        .map((result) =>
          String(result.data?.submitDishScan.status ?? errorCodeOf(result)),
        )
        .sort((left, right) => left.localeCompare(right));
      expect(outcomes).toEqual(['AR_LIMIT_REACHED', 'QUEUED']);
      expect(await quotaOf(owner)).toMatchObject({ used: 1 });
    });

    it('refuses the 4th scan sent for one dish with DISH_SCAN_LIMIT', async () => {
      const owner = await givenOwner();
      for (let sent = 0; sent < 3; sent++) {
        const uuid = await givenScanReadyToSubmit(owner);
        expect((await submit(owner, uuid)).data?.submitDishScan.status).toBe(
          'QUEUED',
        );
        await dataSource
          .getRepository(DishScan)
          .update({ uuid }, { status: DishScanStatus.FAILED });
      }
      // A capture that was already open when the third one was sent.
      const fourth = await createScan(
        dataSource,
        owner.dish,
        owner.restaurant.id,
        { status: DishScanStatus.UPLOADING },
      );
      await addScanPhotoRows(dataSource, fourth, MIN_PHOTOS);

      const result = await submit(owner, fourth.uuid);

      expect(errorCodeOf(result)).toBe('DISH_SCAN_LIMIT');
      expect(
        await dataSource
          .getRepository(DishScan)
          .countBy({ dishId: owner.dish.id, submittedAt: Not(IsNull()) }),
      ).toBe(3);
    });

    it('refuses to submit a discarded scan', async () => {
      const owner = await givenOwner();
      const uuid = await givenScanReadyToSubmit(owner);
      await gql(app, owner.token, DISCARD, { uuid });

      const result = await submit(owner, uuid);

      expect(errorCodeOf(result)).toBe('DISH_SCAN_NOT_SUBMITTABLE');
    });
  });

  describe('one scan in flight per dish (partial unique index, real database)', () => {
    it('refuses a second active scan of a dish, but not next to finished, discarded or deleted ones', async () => {
      const owner = await givenOwner();
      await createScan(dataSource, owner.dish, owner.restaurant.id, {
        status: DishScanStatus.CAPTURING,
      });

      await expect(
        createScan(dataSource, owner.dish, owner.restaurant.id, {
          status: DishScanStatus.QUEUED,
        }),
      ).rejects.toMatchObject({ driverError: { code: '23505' } });
      for (const status of [
        DishScanStatus.READY,
        DishScanStatus.FAILED,
        DishScanStatus.APPLIED,
        DishScanStatus.DISCARDED,
      ]) {
        await expect(
          createScan(dataSource, owner.dish, owner.restaurant.id, { status }),
        ).resolves.toBeDefined();
      }
      await expect(
        createScan(dataSource, owner.dish, owner.restaurant.id, {
          status: DishScanStatus.PROCESSING,
          deletedAt: new Date(),
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('owner isolation', () => {
    it("answers not found to every operation on another owner's dish and scan, and changes nothing", async () => {
      const ownerA = await givenOwner();
      const ownerB = await givenOwner();
      const scanUuid = await givenScanReadyToSubmit(ownerA);
      const modelPath = await writeStoredFile(`scans/${scanUuid}/photos/0.jpg`);
      const before = await findScan(dataSource, scanUuid);

      const results: Array<[string, GraphQLResult]> = [
        [
          'start',
          await gql(app, ownerB.token, START, { dishUuid: ownerA.dish.uuid }),
        ],
        ['submit', await submit(ownerB, scanUuid)],
        ['apply', await gql(app, ownerB.token, APPLY, { uuid: scanUuid })],
        ['discard', await gql(app, ownerB.token, DISCARD, { uuid: scanUuid })],
        [
          'myDishScan',
          await gql(app, ownerB.token, MY_SCAN, { uuid: scanUuid }),
        ],
        [
          'myDishScans',
          await gql(app, ownerB.token, MY_SCANS, {
            dishUuid: ownerA.dish.uuid,
          }),
        ],
      ];

      expect(
        results.map(([operation, result]) => [operation, errorCodeOf(result)]),
      ).toEqual(results.map(([operation]) => [operation, 'NOT_FOUND']));
      const after = await findScan(dataSource, scanUuid);
      expect(after).toMatchObject({
        status: before.status,
        photosCount: before.photosCount,
        submittedAt: null,
      });
      expect(existsSync(modelPath)).toBe(true);
      expect(
        await dataSource
          .getRepository(DishScan)
          .countBy({ restaurantId: ownerB.restaurant.id }),
      ).toBe(0);
      expect(
        (await findDish(dataSource, ownerA.dish.id)).arSlotConsumedAt,
      ).toBeNull();
    });
  });

  describe('myDishScan / myDishScans', () => {
    it('lists the scans of a dish newest first', async () => {
      const owner = await givenOwner();
      const older = await givenSentScan(owner, DishScanStatus.FAILED);
      const newer = await givenSentScan(owner, DishScanStatus.READY);

      const result = await gql(app, owner.token, MY_SCANS, {
        dishUuid: owner.dish.uuid,
      });

      expect(
        result.data?.myDishScans.map((scan: { uuid: string }) => scan.uuid),
      ).toEqual([newer.uuid, older.uuid]);
    });

    it('answers not found for a scan of a deleted dish', async () => {
      const owner = await givenOwner();
      const scan = await givenSentScan(owner, DishScanStatus.READY);
      await gql(app, owner.token, REMOVE_DISH, { uuid: owner.dish.uuid });

      expect(
        errorCodeOf(await gql(app, owner.token, MY_SCAN, { uuid: scan.uuid })),
      ).toBe('NOT_FOUND');
    });
  });

  describe('applyDishScan', () => {
    const givenReadyScan = (
      owner: OwnerContext,
      status = DishScanStatus.READY,
    ) =>
      givenSentScan(owner, status).then(async (scan) => {
        const fields = {
          glbKey: `scans/${scan.uuid}/model.glb`,
          usdzKey: `scans/${scan.uuid}/model.usdz`,
          sizeBytes: 1000,
        };
        await dataSource
          .getRepository(DishScan)
          .update({ id: scan.id }, fields);
        return Object.assign(scan, fields);
      });

    it('gives the dish the scan model and sends the previously applied scan back to ready', async () => {
      const owner = await givenOwner();
      const previous = await givenReadyScan(owner, DishScanStatus.APPLIED);
      const next = await givenReadyScan(owner);

      const result = await gql(app, owner.token, APPLY, { uuid: next.uuid });

      expect(result.data?.applyDishScan).toMatchObject({
        status: 'APPLIED',
        glbUrl: `${E2E_FILES_BASE_URL}/scans/${next.uuid}/model.glb`,
      });
      expect((await findScan(dataSource, previous.uuid)).status).toBe(
        DishScanStatus.READY,
      );
      expect(
        (await gql(app, owner.token, MY_DISH, { uuid: owner.dish.uuid })).data
          ?.myDish,
      ).toMatchObject({
        modelGlbUrl: `${E2E_FILES_BASE_URL}/scans/${next.uuid}/model.glb`,
        modelUsdzUrl: `${E2E_FILES_BASE_URL}/scans/${next.uuid}/model.usdz`,
      });
    });

    it('is idempotent on the applied scan', async () => {
      const owner = await givenOwner();
      const scan = await givenReadyScan(owner);

      await gql(app, owner.token, APPLY, { uuid: scan.uuid });
      const again = await gql(app, owner.token, APPLY, { uuid: scan.uuid });

      expect(again.data?.applyDishScan.status).toBe('APPLIED');
    });

    it.each([
      DishScanStatus.QUEUED,
      DishScanStatus.FAILED,
      DishScanStatus.DISCARDED,
    ])(
      'refuses a %s scan with DISH_SCAN_NOT_READY and leaves the dish model alone',
      async (status) => {
        const owner = await givenOwner();
        const scan = await givenSentScan(owner, status);

        const result = await gql(app, owner.token, APPLY, { uuid: scan.uuid });

        expect(errorCodeOf(result)).toBe('DISH_SCAN_NOT_READY');
        expect(
          (await findDish(dataSource, owner.dish.id)).modelGlbUrl,
        ).toBeNull();
      },
    );
  });

  describe('discardDishScan', () => {
    it('discards a ready scan and deletes its files', async () => {
      const owner = await givenOwner();
      const scan = await givenSentScan(
        owner,
        DishScanStatus.READY,
        owner.dish,
        {
          glbKey: 'pending',
        },
      );
      const glbPath = await writeStoredFile(`scans/${scan.uuid}/model.glb`);
      const usdzPath = await writeStoredFile(`scans/${scan.uuid}/model.usdz`);

      const result = await gql(app, owner.token, DISCARD, { uuid: scan.uuid });

      expect(result.data?.discardDishScan).toMatchObject({
        status: 'DISCARDED',
        glbUrl: null,
      });
      expect(existsSync(glbPath)).toBe(false);
      expect(existsSync(usdzPath)).toBe(false);
    });

    it('discards a capture in progress with its photo files and rows', async () => {
      const owner = await givenOwner();
      const uuid = await givenScanReadyToSubmit(owner);
      const photoPath = await writeStoredFile(`scans/${uuid}/photos/3.jpg`);

      const result = await gql(app, owner.token, DISCARD, { uuid });

      expect(result.data?.discardDishScan).toMatchObject({
        status: 'DISCARDED',
        photosCount: 0,
      });
      expect(existsSync(photoPath)).toBe(false);
      expect(await dataSource.getRepository(DishScanPhoto).count()).toBe(0);
    });

    it('is idempotent on a discarded scan', async () => {
      const owner = await givenOwner();
      const scan = await givenSentScan(owner, DishScanStatus.FAILED);

      await gql(app, owner.token, DISCARD, { uuid: scan.uuid });
      const again = await gql(app, owner.token, DISCARD, { uuid: scan.uuid });

      expect(again.data?.discardDishScan.status).toBe('DISCARDED');
    });

    it.each([
      DishScanStatus.QUEUED,
      DishScanStatus.PROCESSING,
      DishScanStatus.OPTIMIZING,
      DishScanStatus.APPLIED,
    ])(
      'refuses a %s scan with DISH_SCAN_NOT_DISCARDABLE and keeps its files',
      async (status) => {
        const owner = await givenOwner();
        const scan = await givenSentScan(owner, status);
        const filePath = await writeStoredFile(`scans/${scan.uuid}/model.glb`);

        const result = await gql(app, owner.token, DISCARD, {
          uuid: scan.uuid,
        });

        expect(errorCodeOf(result)).toBe('DISH_SCAN_NOT_DISCARDABLE');
        expect((await findScan(dataSource, scan.uuid)).status).toBe(status);
        expect(existsSync(filePath)).toBe(true);
      },
    );
  });

  describe('slot release', () => {
    const givenDishWithAppliedModel = async (owner: OwnerContext) => {
      const scan = await givenSentScan(owner, DishScanStatus.APPLIED);
      await dataSource.getRepository(Dish).update(
        { id: owner.dish.id },
        {
          arSlotConsumedAt: new Date(),
          modelGlbUrl: `${E2E_FILES_BASE_URL}/scans/${scan.uuid}/model.glb`,
          modelUsdzUrl: `${E2E_FILES_BASE_URL}/scans/${scan.uuid}/model.usdz`,
        },
      );
      return scan;
    };

    it('frees the slot when the dish is deleted, so another dish can take it', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      await givenDishWithAppliedModel(owner);
      const otherDish = await createDish(dataSource, owner.categoryId);
      expect(
        errorCodeOf(
          await gql(app, owner.token, START, { dishUuid: otherDish.uuid }),
        ),
      ).toBe('AR_LIMIT_REACHED');

      await gql(app, owner.token, REMOVE_DISH, { uuid: owner.dish.uuid });

      expect(await quotaOf(owner)).toMatchObject({ used: 0, remaining: 1 });
      expect(
        (await gql(app, owner.token, START, { dishUuid: otherDish.uuid })).data
          ?.startDishScan.status,
      ).toBe('CAPTURING');
    });

    it('frees the slot and sends the applied scan back to ready when the model is removed', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const scan = await givenDishWithAppliedModel(owner);

      const result = await gql(app, owner.token, UPDATE_DISH, {
        uuid: owner.dish.uuid,
        args: { modelGlbUrl: null, modelUsdzUrl: null },
      });

      expect(result.errors).toBeUndefined();
      expect(
        (await gql(app, owner.token, MY_DISH, { uuid: owner.dish.uuid })).data
          ?.myDish.arSlotConsumed,
      ).toBe(false);
      expect((await findScan(dataSource, scan.uuid)).status).toBe(
        DishScanStatus.READY,
      );
      expect(await quotaOf(owner)).toMatchObject({ used: 0, remaining: 1 });
    });

    it('keeps the slot when the model is removed while a new scan is in flight', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      await givenDishWithAppliedModel(owner);
      await givenSentScan(owner, DishScanStatus.PROCESSING);

      await gql(app, owner.token, UPDATE_DISH, {
        uuid: owner.dish.uuid,
        args: { modelGlbUrl: null, modelUsdzUrl: null },
      });

      expect(
        (await findDish(dataSource, owner.dish.id)).arSlotConsumedAt,
      ).not.toBeNull();
      expect(await quotaOf(owner)).toMatchObject({ used: 1 });
    });

    it('does not count a soft-deleted dish that consumed a slot', async () => {
      const owner = await givenOwner({ arDishesLimit: 3 });
      await createDish(dataSource, owner.categoryId, {
        arSlotConsumedAt: new Date(),
      });
      await createDish(dataSource, owner.categoryId, {
        arSlotConsumedAt: new Date(),
        deletedAt: new Date(),
      });

      expect(await quotaOf(owner)).toMatchObject({ used: 1, remaining: 2 });
    });

    it('re-applying a ready scan after the model was removed takes a slot again', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const scan = await givenDishWithAppliedModel(owner);
      await gql(app, owner.token, UPDATE_DISH, {
        uuid: owner.dish.uuid,
        args: { modelGlbUrl: null, modelUsdzUrl: null },
      });
      await dataSource
        .getRepository(DishScan)
        .update({ id: scan.id }, { glbKey: `scans/${scan.uuid}/model.glb` });
      expect(await quotaOf(owner)).toMatchObject({ used: 0 });

      const result = await gql(app, owner.token, APPLY, { uuid: scan.uuid });

      expect(result.data?.applyDishScan.status).toBe('APPLIED');
      expect(
        (await findDish(dataSource, owner.dish.id)).arSlotConsumedAt,
      ).not.toBeNull();
      expect(await quotaOf(owner)).toMatchObject({ used: 1, remaining: 0 });
    });

    it('answers AR_LIMIT_REACHED when re-applying with the limit full, and leaves the dish without a model', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const scan = await givenSentScan(
        owner,
        DishScanStatus.READY,
        owner.dish,
        {
          glbKey: 'scans/a/model.glb',
        },
      );
      // Another dish took the only slot while this one had no model
      await createDish(dataSource, owner.categoryId, {
        arSlotConsumedAt: new Date(),
      });

      const result = await gql(app, owner.token, APPLY, { uuid: scan.uuid });

      expect(errorCodeOf(result)).toBe('AR_LIMIT_REACHED');
      const dish = await findDish(dataSource, owner.dish.id);
      expect(dish).toMatchObject({ modelGlbUrl: null, arSlotConsumedAt: null });
      expect((await findScan(dataSource, scan.uuid)).status).toBe(
        DishScanStatus.READY,
      );
    });
  });

  describe('optimistic concurrency of the dish form', () => {
    const MY_DISH_VERSION =
      'query($uuid: String!) { myDish(uuid: $uuid) { updatedAt modelGlbUrl } }';

    it('refuses a save made from a version older than the applied model, keeping the model and the slot', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const formVersion = (
        await gql(app, owner.token, MY_DISH_VERSION, { uuid: owner.dish.uuid })
      ).data?.myDish.updatedAt as string;
      // The phone applies a scan after the desktop form was rendered
      const scan = await givenSentScan(
        owner,
        DishScanStatus.READY,
        owner.dish,
        {
          glbKey: 'scans/x/model.glb',
        },
      );
      await new Promise((resolve) => setTimeout(resolve, 5));
      await gql(app, owner.token, APPLY, { uuid: scan.uuid });

      const stale = await gql(app, owner.token, UPDATE_DISH, {
        uuid: owner.dish.uuid,
        args: {
          price: 200,
          modelGlbUrl: null,
          modelUsdzUrl: null,
          expectedUpdatedAt: formVersion,
        },
      });

      expect(errorCodeOf(stale)).toBe('CONFLICT');
      expect(stale.errors?.[0]?.message).toBe(
        'The dish changed since it was read',
      );
      const dish = await findDish(dataSource, owner.dish.id);
      expect(dish.modelGlbUrl).toContain('scans/x/model.glb');
      expect(dish.arSlotConsumedAt).not.toBeNull();
      expect(Number(dish.price)).toBe(100);
    });

    it('saves a form made from the current version', async () => {
      const owner = await givenOwner();
      const current = (
        await gql(app, owner.token, MY_DISH_VERSION, { uuid: owner.dish.uuid })
      ).data?.myDish.updatedAt as string;

      const result = await gql(app, owner.token, UPDATE_DISH, {
        uuid: owner.dish.uuid,
        args: { price: 200, expectedUpdatedAt: current },
      });

      expect(result.errors).toBeUndefined();
      expect(Number((await findDish(dataSource, owner.dish.id)).price)).toBe(
        200,
      );
    });
  });

  describe('deleting a dish or a category with scans in flight', () => {
    const REMOVE_CATEGORY =
      'mutation($uuid: String!) { removeCategory(uuid: $uuid) { status } }';
    const ACTIVE_STATUSES = [
      DishScanStatus.CAPTURING,
      DishScanStatus.UPLOADING,
      DishScanStatus.QUEUED,
      DishScanStatus.PROCESSING,
    ] as const;

    // One active scan per dish (partial unique index), each with a photo file and row.
    const givenActiveScans = async (owner: OwnerContext) => {
      const scans = [];
      for (const status of ACTIVE_STATUSES) {
        const dish = await createDish(dataSource, owner.categoryId);
        const scan = await createScan(dataSource, dish, owner.restaurant.id, {
          status,
          submittedAt:
            status === DishScanStatus.CAPTURING ||
            status === DishScanStatus.UPLOADING
              ? null
              : new Date(),
        });
        await addScanPhotoRows(dataSource, scan, 1);
        const photoPath = await writeStoredFile(
          `scans/${scan.uuid}/photos/0.jpg`,
        );
        scans.push({ scan, dish, photoPath });
      }
      return scans;
    };

    const expectDiscardedWithoutFiles = async (
      scans: Awaited<ReturnType<typeof givenActiveScans>>,
    ) => {
      for (const { scan, photoPath } of scans) {
        expect((await findScan(dataSource, scan.uuid)).status).toBe(
          DishScanStatus.DISCARDED,
        );
        expect(existsSync(photoPath)).toBe(false);
        expect(
          await dataSource
            .getRepository(DishScanPhoto)
            .countBy({ scanId: scan.id }),
        ).toBe(0);
      }
    };

    it("removeDish discards the dish's capturing/uploading/queued/processing scans and deletes their files", async () => {
      const owner = await givenOwner();
      const scans = await givenActiveScans(owner);

      for (const { dish } of scans) {
        await gql(app, owner.token, REMOVE_DISH, { uuid: dish.uuid });
      }

      await expectDiscardedWithoutFiles(scans);
    });

    it('removeDish leaves finished scans and other dishes alone', async () => {
      const owner = await givenOwner();
      const ready = await givenSentScan(owner, DishScanStatus.READY);
      const otherDish = await createDish(dataSource, owner.categoryId);
      const otherScan = await createScan(
        dataSource,
        otherDish,
        owner.restaurant.id,
        {
          status: DishScanStatus.UPLOADING,
        },
      );

      await gql(app, owner.token, REMOVE_DISH, { uuid: owner.dish.uuid });

      expect((await findScan(dataSource, ready.uuid)).status).toBe(
        DishScanStatus.READY,
      );
      expect((await findScan(dataSource, otherScan.uuid)).status).toBe(
        DishScanStatus.UPLOADING,
      );
    });

    it('removeCategory does the same for every dish of the category, and frees their slots', async () => {
      const owner = await givenOwner({ arDishesLimit: 1 });
      const scans = await givenActiveScans(owner);
      await dataSource
        .getRepository(Dish)
        .update({ id: scans[2].dish.id }, { arSlotConsumedAt: new Date() });
      const category = await dataSource
        .getRepository(Category)
        .findOneByOrFail({ id: owner.categoryId });

      const result = await gql(app, owner.token, REMOVE_CATEGORY, {
        uuid: category.uuid,
      });

      expect(result.errors).toBeUndefined();
      await expectDiscardedWithoutFiles(scans);
      expect(await quotaOf(owner)).toMatchObject({ used: 0, remaining: 1 });
    });

    it.each(['dish', 'category'] as const)(
      'upload photo / discard / submit / apply on a scan whose %s was deleted answer NOT_FOUND and change nothing',
      async (deleted) => {
        const owner = await givenOwner();
        const uuid = await givenScanReadyToSubmit(owner);
        await dataSource.query(
          deleted === 'dish'
            ? 'UPDATE "dishes" SET "deleted_at" = now() WHERE "id" = $1'
            : 'UPDATE "categories" SET "deleted_at" = now() WHERE "id" = $1',
          [deleted === 'dish' ? owner.dish.id : owner.categoryId],
        );

        const upload = await request(app.getHttpServer())
          .post(`/dish-scans/${uuid}/photos`)
          .set('Authorization', `Bearer ${owner.token}`)
          .field('index', '30')
          .field('ring', 'mid')
          .attach('photo', JPEG_PHOTO, 'photo.jpg');
        const discard = await gql(app, owner.token, DISCARD, { uuid });
        const submitted = await submit(owner, uuid);
        const applied = await gql(app, owner.token, APPLY, { uuid });
        const read = await gql(app, owner.token, MY_SCAN, { uuid });

        expect(upload.status).toBe(404);
        expect(errorCodeOf(discard)).toBe('NOT_FOUND');
        expect(errorCodeOf(submitted)).toBe('NOT_FOUND');
        expect(errorCodeOf(applied)).toBe('NOT_FOUND');
        expect(errorCodeOf(read)).toBe('NOT_FOUND');
        const scan = await findScan(dataSource, uuid);
        expect(scan).toMatchObject({
          status: DishScanStatus.CAPTURING,
          photosCount: MIN_PHOTOS,
          submittedAt: null,
        });
        expect(
          existsSync(join(E2E_STORAGE_DIR, 'scans', uuid, 'photos', '30.jpg')),
        ).toBe(false);
        expect(await quotaOf(owner)).toMatchObject({ used: 0 });
      },
    );
  });
});
