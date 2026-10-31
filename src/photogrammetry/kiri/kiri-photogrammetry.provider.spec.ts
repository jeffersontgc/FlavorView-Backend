import { zipSync } from 'fflate';
import { DISH_SCAN_FAILURE_REASONS } from '../../utils/constants.js';
import { PhotogrammetryError } from '../photogrammetry.error.js';
import { KiriPhotogrammetryProvider } from './kiri-photogrammetry.provider.js';
import { KIRI_API_BASE_URL, KIRI_UPLOAD_PARAMS } from './kiri.constants.js';

const API_KEY = 'kiri-test-key-never-logged';
const JOB_ID = 'db257833bbf2493cba7c931630f7fc18';
const SIGNED_ZIP_URL =
  'https://kiri-enterprise.s3.us-east-2.amazonaws.com/model.zip?signature=abc';
const GLB = Buffer.concat([
  Buffer.from('glTF'),
  Buffer.from([2, 0, 0, 0, 9, 9]),
]);
const PHOTOS = [
  Buffer.from([0xff, 0xd8, 0xff, 1]),
  Buffer.from([0xff, 0xd8, 0xff, 2]),
];

// KIRI's live envelope (Task 10): `ok: true` with code 200, not the documented 0.
const kiriSuccess = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'success', data, ok: true }), {
    status: 200,
  });

const kiriFailure = (
  httpStatus: number,
  code?: number,
  msg = 'error',
): Response =>
  new Response(JSON.stringify({ code, msg, data: null, ok: false }), {
    status: httpStatus,
  });

const networkError = (code: string): TypeError =>
  Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error(code), { code }),
  });

const timeoutError = (): DOMException =>
  new DOMException('The operation was aborted due to timeout', 'TimeoutError');

const captureError = async (
  promise: Promise<unknown>,
): Promise<PhotogrammetryError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PhotogrammetryError) return error;
    throw error;
  }
  throw new Error('Expected a PhotogrammetryError');
};

describe('KiriPhotogrammetryProvider (mocked HTTP)', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
  let provider: KiriPhotogrammetryProvider;

  const callOf = (index = 0): { url: string; init: RequestInit } => {
    const [url, init] = fetchMock.mock.calls[index];
    return {
      url: url instanceof Request ? url.url : url.toString(),
      init: init ?? {},
    };
  };

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
    provider = new KiriPhotogrammetryProvider(API_KEY, fetchMock);
  });

  describe('createJob', () => {
    it('uploads every photo with the fixed quality parameters and returns the serialize', async () => {
      fetchMock.mockResolvedValue(
        kiriSuccess({ serialize: JOB_ID, calculateType: 1 }),
      );

      await expect(provider.createJob(PHOTOS)).resolves.toEqual({
        jobId: JOB_ID,
      });

      const { url, init } = callOf();
      expect(url).toBe(`${KIRI_API_BASE_URL}/photo/image`);
      expect(init.method).toBe('POST');
      expect(init.headers).toEqual({ Authorization: `Bearer ${API_KEY}` });
      expect(init.signal).toBeInstanceOf(AbortSignal);
      const form = init.body as FormData;
      const images = form.getAll('imagesFiles') as File[];
      expect(images.map((image) => [image.name, image.type])).toEqual([
        ['0.jpg', 'image/jpeg'],
        ['1.jpg', 'image/jpeg'],
      ]);
      expect(Buffer.from(await images[1].arrayBuffer())).toEqual(PHOTOS[1]);
      expect(
        Object.fromEntries(
          Object.keys(KIRI_UPLOAD_PARAMS).map((name) => [name, form.get(name)]),
        ),
      ).toEqual({
        modelQuality: '0',
        textureQuality: '1',
        isMask: '1',
        textureSmoothing: '0',
        fileFormat: 'glb',
      });
    });

    it('treats an upload answered without a serialize as unconfirmed, never retried', async () => {
      fetchMock.mockResolvedValue(kiriSuccess({}));

      const error = await captureError(provider.createJob(PHOTOS));

      expect(error).toMatchObject({
        retryable: false,
        failureReason: DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
      });
    });

    it('never retries an upload that timed out (KIRI may have created and charged the job)', async () => {
      fetchMock.mockRejectedValue(timeoutError());

      const error = await captureError(provider.createJob(PHOTOS));

      expect(error).toMatchObject({
        retryable: false,
        failureReason: DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
      });
    });

    it.each(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'])(
      'retries an upload that never connected (%s)',
      async (code) => {
        fetchMock.mockRejectedValue(networkError(code));

        const error = await captureError(provider.createJob(PHOTOS));

        expect(error).toMatchObject({
          retryable: true,
          failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
        });
      },
    );

    it('does not retry a connection reset during the upload', async () => {
      fetchMock.mockRejectedValue(networkError('ECONNRESET'));

      expect((await captureError(provider.createJob(PHOTOS))).retryable).toBe(
        false,
      );
    });

    // The job may exist (and be charged) behind any of these: unconfirmed, never retried.
    it.each([
      ['HTTP 502 without a body code', () => kiriFailure(502)],
      ['HTTP 500 without a body code', () => kiriFailure(500)],
      ['HTTP 504 with an HTML page', () => new Response('<html>Gateway timeout</html>', { status: 504 })],
      ['HTTP 503', () => kiriFailure(503)],
      ['200 with an unreadable body', () => new Response('not json', { status: 200 })],
      ['200 with ok: false and an unknown code', () => kiriFailure(200, 9999)],
    ])(
      'an upload answered %s is UPLOAD_UNCONFIRMED and not retryable',
      async (_case, answer) => {
        fetchMock.mockResolvedValue(answer());

        const error = await captureError(provider.createJob(PHOTOS));

        expect(error).toMatchObject({
          retryable: false,
          failureReason: DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
      },
    );

    // A known refusal keeps its reason, but is not retried either once the request was sent.
    it.each([
      ['429 (rate limit)', kiriFailure(429), DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE],
      ['401 (bad key)', kiriFailure(401), DISH_SCAN_FAILURE_REASONS.PROVIDER_AUTH],
      ['403 (no credits)', kiriFailure(403), DISH_SCAN_FAILURE_REASONS.NO_CREDITS],
      ['400', kiriFailure(400), DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS],
      ['500 with code 2007 (too few photos)', kiriFailure(500, 2007), DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS],
    ])(
      'an upload answered %s keeps its reason and is not retryable',
      async (_case, response, failureReason) => {
        fetchMock.mockResolvedValue(response);

        const error = await captureError(provider.createJob(PHOTOS));

        expect(error).toMatchObject({ retryable: false, failureReason });
      },
    );
  });

  describe('getJob', () => {
    it('asks the status of the job by its encoded serialize', async () => {
      fetchMock.mockResolvedValue(
        kiriSuccess({ serialize: JOB_ID, status: 0 }),
      );

      await provider.getJob('a b/c');

      expect(callOf().url).toBe(
        `${KIRI_API_BASE_URL}/model/getStatus?serialize=a%20b%2Fc`,
      );
      expect(callOf().init).toMatchObject({
        method: 'GET',
        headers: { Authorization: `Bearer ${API_KEY}` },
      });
    });

    it.each([
      [-1, { state: 'processing' }],
      [0, { state: 'processing' }],
      [3, { state: 'processing' }],
      [2, { state: 'done' }],
      [
        1,
        {
          state: 'failed',
          failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
        },
      ],
      [
        4,
        {
          state: 'failed',
          failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_EXPIRED,
        },
      ],
      [99, { state: 'processing' }],
    ])('maps KIRI status %i', async (status, expected) => {
      fetchMock.mockResolvedValue(kiriSuccess({ serialize: JOB_ID, status }));

      expect(await provider.getJob(JOB_ID)).toEqual(expected);
    });

    it('keeps polling when the status is missing', async () => {
      fetchMock.mockResolvedValue(kiriSuccess({ serialize: JOB_ID }));

      expect(await provider.getJob(JOB_ID)).toEqual({ state: 'processing' });
    });

    it('retries a status call that timed out', async () => {
      fetchMock.mockRejectedValue(timeoutError());

      expect((await captureError(provider.getJob(JOB_ID))).retryable).toBe(
        true,
      );
    });
  });

  describe('error answers', () => {
    it.each([
      [
        '429 (rate limit)',
        kiriFailure(429),
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      ],
      [
        '500 without a body code',
        kiriFailure(500),
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      ],
      [
        '502 with an HTML page',
        new Response('<html>Bad gateway</html>', { status: 502 }),
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      ],
      [
        '503',
        kiriFailure(503),
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      ],
      [
        '401 (bad key, fixable)',
        kiriFailure(401),
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_AUTH,
      ],
      [
        '403 (no credits)',
        kiriFailure(403),
        false,
        DISH_SCAN_FAILURE_REASONS.NO_CREDITS,
      ],
      [
        '400',
        kiriFailure(400),
        false,
        DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
      ],
      ['404', kiriFailure(404), false, DISH_SCAN_FAILURE_REASONS.JOB_NOT_FOUND],
      [
        '500 with code 2006 (unknown serialize)',
        kiriFailure(500, 2006),
        false,
        DISH_SCAN_FAILURE_REASONS.JOB_NOT_FOUND,
      ],
      [
        '500 with code 2002 (expired)',
        kiriFailure(500, 2002),
        false,
        DISH_SCAN_FAILURE_REASONS.MODEL_EXPIRED,
      ],
      [
        '500 with code 2001 (failed)',
        kiriFailure(500, 2001),
        false,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
      ],
      [
        '500 with code 2000 (still processing)',
        kiriFailure(500, 2000),
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      ],
      [
        '500 with code 2007 (too few photos)',
        kiriFailure(500, 2007),
        false,
        DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
      ],
      [
        '200 with ok: false',
        kiriFailure(200, 2003),
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      ],
    ])('classifies %s', async (_case, response, retryable, failureReason) => {
      fetchMock.mockResolvedValue(response);

      const error = await captureError(provider.getJob(JOB_ID));

      expect(error).toMatchObject({ retryable, failureReason });
    });

    it('never puts the API key in an error message', async () => {
      fetchMock.mockResolvedValue(kiriFailure(401, undefined, 'invalid token'));

      expect(
        (await captureError(provider.getJob(JOB_ID))).message,
      ).not.toContain(API_KEY);
    });
  });

  describe('downloadModel', () => {
    const answerZipLink = (archive: Buffer | Response) => {
      fetchMock
        .mockResolvedValueOnce(
          kiriSuccess({ serialize: JOB_ID, modelUrl: SIGNED_ZIP_URL }),
        )
        .mockResolvedValueOnce(
          archive instanceof Response
            ? archive
            : new Response(new Uint8Array(archive)),
        );
    };

    it('fetches the signed link without the API key and extracts the .glb of the zip', async () => {
      answerZipLink(
        Buffer.from(
          zipSync({
            'readme.txt': new Uint8Array([1]),
            '3DModel.glb': new Uint8Array(GLB),
          }),
        ),
      );

      const glb = await provider.downloadModel(JOB_ID);

      expect(glb).toEqual(GLB);
      expect(callOf(0).url).toBe(
        `${KIRI_API_BASE_URL}/model/getModelZip?serialize=${JOB_ID}`,
      );
      expect(callOf(1).url).toBe(SIGNED_ZIP_URL);
      expect(callOf(1).init.headers).toBeUndefined();
    });

    it('accepts a raw .glb download', async () => {
      answerZipLink(GLB);

      expect(await provider.downloadModel(JOB_ID)).toEqual(GLB);
    });

    it('fails for good when the zip holds no .glb', async () => {
      answerZipLink(
        Buffer.from(zipSync({ '3DModel.obj': new Uint8Array([1, 2]) })),
      );

      const error = await captureError(provider.downloadModel(JOB_ID));

      expect(error).toMatchObject({
        retryable: false,
        failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING,
      });
    });

    it('retries when the link is missing or the storage answers an error', async () => {
      fetchMock.mockResolvedValueOnce(kiriSuccess({ serialize: JOB_ID }));
      expect(
        (await captureError(provider.downloadModel(JOB_ID))).retryable,
      ).toBe(true);

      answerZipLink(new Response('expired', { status: 403 }));
      expect(
        (await captureError(provider.downloadModel(JOB_ID))).retryable,
      ).toBe(true);

      fetchMock
        .mockResolvedValueOnce(
          kiriSuccess({ serialize: JOB_ID, modelUrl: SIGNED_ZIP_URL }),
        )
        .mockRejectedValueOnce(networkError('ECONNRESET'));
      expect(
        (await captureError(provider.downloadModel(JOB_ID))).retryable,
      ).toBe(true);
    });

    it('fails for good when KIRI says the model expired', async () => {
      fetchMock.mockResolvedValue(kiriFailure(500, 2002));

      const error = await captureError(provider.downloadModel(JOB_ID));

      expect(error).toMatchObject({
        retryable: false,
        failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_EXPIRED,
      });
    });
  });
});
