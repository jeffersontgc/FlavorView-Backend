import { envValidationSchema } from './env.validation.js';

const ACCESS_SECRET = 'a'.repeat(40);
const REFRESH_SECRET = 'b'.repeat(40);
const WEBHOOK_SECRET = 'c'.repeat(40);

const BASE_ENV = {
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: '5432',
  POSTGRES_USER: 'postgres',
  POSTGRES_PASSWORD: 'postgres',
  POSTGRES_DB: 'web_be',
  ACCESS_TOKEN_SECRET: ACCESS_SECRET,
  REFRESH_TOKEN_SECRET: REFRESH_SECRET,
  PHOTOGRAMMETRY_PROVIDER: 'fake',
};

const S3_ENV = {
  STORAGE_DRIVER: 's3',
  S3_BUCKET: 'flavorview',
  S3_ACCESS_KEY_ID: 'key-id',
  S3_SECRET_ACCESS_KEY: 'key-secret',
  S3_PUBLIC_BASE_URL: 'https://files.flavorview.app',
};

const errorOf = (env: Record<string, string>): string | undefined =>
  envValidationSchema.validate({ ...BASE_ENV, ...env }, { abortEarly: false })
    .error?.message;

describe('envValidationSchema (scan settings)', () => {
  it('accepts the minimal development env and defaults the storage driver to local', () => {
    const { error, value } = envValidationSchema.validate(BASE_ENV);

    expect(error).toBeUndefined();
    expect(value.STORAGE_DRIVER).toBe('local');
  });

  it('defaults the provider to kiri, which then needs its key', () => {
    const { PHOTOGRAMMETRY_PROVIDER: _provider, ...withoutProvider } = BASE_ENV;

    expect(
      envValidationSchema.validate(withoutProvider).error?.message,
    ).toContain('PHOTOGRAMMETRY_PROVIDER=kiri requires KIRI_API_KEY');
    expect(
      errorOf({ PHOTOGRAMMETRY_PROVIDER: 'kiri', KIRI_API_KEY: 'key' }),
    ).toBeUndefined();
  });

  it('refuses an unknown provider', () => {
    expect(errorOf({ PHOTOGRAMMETRY_PROVIDER: 'meshroom' })).toContain(
      'PHOTOGRAMMETRY_PROVIDER',
    );
  });

  it('requires every bucket variable for the s3 driver, naming the missing ones', () => {
    expect(errorOf(S3_ENV)).toBeUndefined();
    expect(
      errorOf({ ...S3_ENV, S3_BUCKET: '', S3_SECRET_ACCESS_KEY: '' }),
    ).toContain('STORAGE_DRIVER=s3 requires S3_BUCKET, S3_SECRET_ACCESS_KEY');
  });

  it('requires a webhook secret when the API has a public URL', () => {
    expect(errorOf({ PUBLIC_API_URL: 'https://api.flavorview.app' })).toContain(
      'PUBLIC_API_URL (KIRI webhook) requires KIRI_WEBHOOK_SECRET',
    );
    expect(
      errorOf({
        PUBLIC_API_URL: 'https://api.flavorview.app',
        KIRI_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }),
    ).toBeUndefined();
  });

  it.each([
    ['too short', 'short-secret'],
    ['not URL-safe', `${'d'.repeat(40)}/?#`],
  ])(
    'refuses a webhook secret that is %s without echoing it',
    (_case, secret) => {
      const message = errorOf({
        PUBLIC_API_URL: 'https://api.flavorview.app',
        KIRI_WEBHOOK_SECRET: secret,
      });

      expect(message).toContain('KIRI_WEBHOOK_SECRET');
      expect(message).not.toContain(secret);
    },
  );

  it('refuses a public URL that is not a URL', () => {
    expect(
      errorOf({
        PUBLIC_API_URL: 'api.flavorview',
        KIRI_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }),
    ).toContain('PUBLIC_API_URL');
  });

  it('accepts the USD Python interpreter and the fake provider switches', () => {
    expect(
      errorOf({
        USD_PYTHON_BIN: 'C:/Python314/python.exe',
        FAKE_PROVIDER_FAIL: '1',
        FAKE_PROVIDER_DOWNLOAD_FAILURES: '2',
        SCAN_WORKER_ENABLED: 'false',
      }),
    ).toBeUndefined();
    expect(errorOf({ FAKE_PROVIDER_FAIL: 'yes' })).toContain(
      'FAKE_PROVIDER_FAIL',
    );
  });
});
