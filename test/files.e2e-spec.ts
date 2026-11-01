import type { NestExpressApplication } from '@nestjs/platform-express';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { createE2eApp, resetE2eState } from './support/e2e-app.js';
import { E2E_STORAGE_DIR } from './support/e2e-env.js';

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const WEB_APP_ORIGIN = 'https://flavorview-menu.vercel.app';

describe('Local file storage served at /files (e2e)', () => {
  let app: NestExpressApplication;
  let scanUuid: string;

  const storeFile = async (key: string, content = 'file'): Promise<void> => {
    const path = join(E2E_STORAGE_DIR, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  };

  beforeAll(async () => {
    app = await createE2eApp();
  });

  beforeEach(async () => {
    scanUuid = uuidv4();
    await storeFile(`scans/${scanUuid}/model.glb`, 'glb');
    await storeFile(`scans/${scanUuid}/model.usdz`, 'usdz');
    await storeFile(`scans/${scanUuid}/textures/texture_0.jpg`, 'jpg');
    await storeFile(`scans/${scanUuid}/photos/0.jpg`, 'secret photo');
  });

  afterEach(async () => {
    await resetE2eState(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it.each([
    ['model.glb', 'model/gltf-binary'],
    ['model.usdz', 'model/vnd.usdz+zip'],
    ['textures/texture_0.jpg', 'image/jpeg'],
  ])(
    'serves %s as %s, immutable and loadable from other origins',
    async (file, contentType) => {
      // A browser on a web app's domain (model-viewer fetches the model with CORS, without credentials)
      const response = await request(app.getHttpServer())
        .get(`/files/scans/${scanUuid}/${file}`)
        .set('Origin', WEB_APP_ORIGIN);

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain(contentType);
      expect(response.headers['cache-control']).toBe(IMMUTABLE_CACHE_CONTROL);
      expect(response.headers['cross-origin-resource-policy']).toBe(
        'cross-origin',
      );
      expect(response.headers['access-control-allow-origin']).toBe('*');
    },
  );

  it.each([
    ['the plain path', (uuid: string) => `/files/scans/${uuid}/photos/0.jpg`],
    [
      'the photos folder itself',
      (uuid: string) => `/files/scans/${uuid}/photos/`,
    ],
    [
      'a percent-encoded letter',
      (uuid: string) => `/files/scans/${uuid}/%70hotos/0.jpg`,
    ],
    [
      'an encoded slash',
      (uuid: string) => `/files/scans/${uuid}%2Fphotos%2F0.jpg`,
    ],
    [
      'an encoded backslash',
      (uuid: string) => `/files/scans/${uuid}/photos%5C0.jpg`,
    ],
    [
      'a malformed escape',
      (uuid: string) => `/files/scans/${uuid}/photos/%E0%A4%A.jpg`,
    ],
    [
      'another letter case',
      (uuid: string) => `/files/scans/${uuid}/PHOTOS/0.jpg`,
    ],
    [
      'a trailing dot (Windows drops it)',
      (uuid: string) => `/files/scans/${uuid}/photos./0.jpg`,
    ],
    [
      'a trailing space (Windows drops it)',
      (uuid: string) => `/files/scans/${uuid}/photos%20/0.jpg`,
    ],
    [
      'a dot segment',
      (uuid: string) => `/files/scans/${uuid}/textures/../photos/0.jpg`,
    ],
  ])('never serves capture photos (%s)', async (_case, buildPath) => {
    const response = await request(app.getHttpServer()).get(
      buildPath(scanUuid),
    );

    expect(response.status).toBe(404);
    expect(response.text).not.toContain('secret photo');
  });

  it('answers 404 for a missing file and never lists a folder', async () => {
    expect(
      (
        await request(app.getHttpServer()).get(
          `/files/scans/${scanUuid}/missing.glb`,
        )
      ).status,
    ).toBe(404);
    expect(
      (await request(app.getHttpServer()).get(`/files/scans/${scanUuid}/`))
        .status,
    ).toBe(404);
  });
});
