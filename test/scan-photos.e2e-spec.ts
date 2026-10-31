import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { DishScanPhoto } from '../src/dish-scans/dish-scan-photos.entity.js';
import type { DishScan } from '../src/dish-scans/dish-scans.entity.js';
import { SCAN_PHOTO, SCAN_PHOTO_THROTTLE } from '../src/utils/constants.js';
import { DishScanStatus, ScanRing } from '../src/utils/enums/dish-scans.js';
import { createE2eApp, resetE2eState, signIn } from './support/e2e-app.js';
import {
  createCategory,
  createDish,
  createRestaurantWithOwner,
  createRootUser,
  createScan,
  findScan,
} from './support/e2e-database.js';
import { E2E_STORAGE_DIR } from './support/e2e-env.js';

const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
]);
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);
const CONCURRENT_UPLOADS = 5;

const buildJpeg = (marker: number): Buffer =>
  Buffer.concat([JPEG_BYTES, Buffer.from([marker])]);

interface UploadFields {
  index?: string | number;
  ring?: string;
  photo?: Buffer | null;
  fileName?: string;
}

describe('Scan photo upload POST /dish-scans/:uuid/photos (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  const upload = (
    scanUuid: string,
    token: string | null,
    fields: UploadFields = {},
  ) => {
    const call = request(app.getHttpServer()).post(
      `/dish-scans/${scanUuid}/photos`,
    );
    if (token) call.set('Authorization', `Bearer ${token}`);
    call
      .field('index', String(fields.index ?? 0))
      .field('ring', fields.ring ?? ScanRing.LOW);
    if (fields.photo !== null)
      call.attach(
        'photo',
        fields.photo ?? buildJpeg(0),
        fields.fileName ?? 'photo.jpg',
      );
    return call;
  };

  const givenOwnerWithScan = async (status = DishScanStatus.CAPTURING) => {
    const { restaurant, email } = await createRestaurantWithOwner(dataSource);
    const category = await createCategory(dataSource, restaurant.id);
    const dish = await createDish(dataSource, category.id);
    const scan = await createScan(dataSource, dish, restaurant.id, { status });
    return { token: await signIn(app, email), scan };
  };

  const photoPath = (scan: DishScan, index: number): string =>
    join(E2E_STORAGE_DIR, 'scans', scan.uuid, 'photos', `${index}.jpg`);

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

  it('stores the JPEG, answers the count and moves the scan to uploading', async () => {
    const { token, scan } = await givenOwnerWithScan();
    const photo = buildJpeg(7);

    const response = await upload(scan.uuid, token, {
      index: 4,
      ring: ScanRing.MID,
      photo,
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ index: 4, photosCount: 1 });
    expect(await readFile(photoPath(scan, 4))).toEqual(photo);
    expect(await findScan(dataSource, scan.uuid)).toMatchObject({
      status: DishScanStatus.UPLOADING,
      photosCount: 1,
    });
  });

  it('keeps accepting photos while uploading', async () => {
    const { token, scan } = await givenOwnerWithScan(DishScanStatus.UPLOADING);

    const response = await upload(scan.uuid, token, { index: 0 });

    expect(response.status).toBe(201);
  });

  it('replaces the file of an index sent again without counting it twice, and updates its ring', async () => {
    const { token, scan } = await givenOwnerWithScan();
    await upload(scan.uuid, token, {
      index: 2,
      ring: ScanRing.LOW,
      photo: buildJpeg(1),
    });
    await upload(scan.uuid, token, { index: 3, photo: buildJpeg(2) });

    const again = await upload(scan.uuid, token, {
      index: 2,
      ring: ScanRing.TOP,
      photo: buildJpeg(9),
    });

    expect(again.body).toEqual({ index: 2, photosCount: 2 });
    expect(await readFile(photoPath(scan, 2))).toEqual(buildJpeg(9));
    const row = await dataSource
      .getRepository(DishScanPhoto)
      .findOneByOrFail({ scanId: scan.id, index: 2 });
    expect(row.ring).toBe(ScanRing.TOP);
  });

  it('counts one index once when it is uploaded several times at once', async () => {
    const { token, scan } = await givenOwnerWithScan();

    const responses = await Promise.all(
      Array.from({ length: CONCURRENT_UPLOADS }, (_, attempt) =>
        upload(scan.uuid, token, { index: 5, photo: buildJpeg(attempt) }),
      ),
    );

    expect(responses.map((response) => response.status)).toEqual(
      Array(CONCURRENT_UPLOADS).fill(201),
    );
    expect((await findScan(dataSource, scan.uuid)).photosCount).toBe(1);
    expect(
      await dataSource
        .getRepository(DishScanPhoto)
        .countBy({ scanId: scan.id }),
    ).toBe(1);
  });

  it('rejects a PNG renamed .jpg (the content is sniffed) and writes nothing', async () => {
    const { token, scan } = await givenOwnerWithScan();

    const response = await upload(scan.uuid, token, {
      photo: PNG_BYTES,
      fileName: 'photo.jpg',
    });

    expect(response.status).toBe(400);
    expect(existsSync(photoPath(scan, 0))).toBe(false);
    expect((await findScan(dataSource, scan.uuid)).photosCount).toBe(0);
  });

  it('rejects a file over 4 MB with 413', async () => {
    const { token, scan } = await givenOwnerWithScan();
    const oversized = Buffer.concat([
      JPEG_BYTES,
      Buffer.alloc(SCAN_PHOTO.MAX_BYTES),
    ]);

    const response = await upload(scan.uuid, token, { photo: oversized });

    expect(response.status).toBe(413);
    expect(existsSync(photoPath(scan, 0))).toBe(false);
  });

  it.each([
    ['index 150', { index: 150 }],
    ['index -1', { index: -1 }],
    ['a non-numeric index', { index: 'abc' }],
    ['an unknown ring', { ring: 'side' }],
    ['no file', { photo: null }],
  ])('rejects %s with 400', async (_case, fields: UploadFields) => {
    const { token, scan } = await givenOwnerWithScan();

    const response = await upload(scan.uuid, token, fields);

    expect(response.status).toBe(400);
    expect((await findScan(dataSource, scan.uuid)).photosCount).toBe(0);
  });

  it('accepts the last index (149)', async () => {
    const { token, scan } = await givenOwnerWithScan();

    expect(
      (await upload(scan.uuid, token, { index: SCAN_PHOTO.MAX_INDEX })).status,
    ).toBe(201);
  });

  it.each([
    DishScanStatus.QUEUED,
    DishScanStatus.READY,
    DishScanStatus.DISCARDED,
  ])('refuses a %s scan with 409', async (status) => {
    const { token, scan } = await givenOwnerWithScan(status);

    const response = await upload(scan.uuid, token);

    expect(response.status).toBe(409);
    expect(existsSync(photoPath(scan, 0))).toBe(false);
  });

  it("answers 404 for another owner's scan and writes no file", async () => {
    const ownerA = await givenOwnerWithScan();
    const ownerB = await givenOwnerWithScan();

    const response = await upload(ownerA.scan.uuid, ownerB.token);

    expect(response.status).toBe(404);
    expect(existsSync(photoPath(ownerA.scan, 0))).toBe(false);
    expect((await findScan(dataSource, ownerA.scan.uuid)).photosCount).toBe(0);
  });

  it('answers 404 for an unknown scan', async () => {
    const { token } = await givenOwnerWithScan();

    expect(
      (await upload('6b7e2a35-4a0e-4c1b-9d36-1f0e8b4f7a21', token)).status,
    ).toBe(404);
  });

  it('answers 401 without a session and 403 to root', async () => {
    const { scan } = await givenOwnerWithScan();
    const root = await createRootUser(dataSource);

    expect((await upload(scan.uuid, null)).status).toBe(401);
    expect((await upload(scan.uuid, 'not-a-token')).status).toBe(401);
    expect(
      (await upload(scan.uuid, await signIn(app, root.email))).status,
    ).toBe(403);
    expect(existsSync(photoPath(scan, 0))).toBe(false);
  });

  it('limits each owner to 200 uploads a minute without slowing down other owners', async () => {
    const ownerA = await givenOwnerWithScan();
    const ownerB = await givenOwnerWithScan();
    for (let sent = 0; sent < SCAN_PHOTO_THROTTLE.limit; sent++) {
      const response = await upload(ownerA.scan.uuid, ownerA.token, {
        index: sent % (SCAN_PHOTO.MAX_INDEX + 1),
      });
      expect(response.status).toBe(201);
    }

    const overLimit = await upload(ownerA.scan.uuid, ownerA.token);
    const otherOwner = await upload(ownerB.scan.uuid, ownerB.token);

    expect(overLimit.status).toBe(429);
    expect(otherOwner.status).toBe(201);
  });
});
