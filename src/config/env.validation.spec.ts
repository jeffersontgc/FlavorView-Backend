import { envValidationSchema } from './env.validation.js';

const ACCESS_SECRET = 'a'.repeat(40);
const REFRESH_SECRET = 'b'.repeat(40);
const MENU_PREVIEW_SECRET = 'd'.repeat(40);
const WEBHOOK_SECRET = 'c'.repeat(40);

const BASE_ENV = {
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: '5432',
  POSTGRES_USER: 'postgres',
  POSTGRES_PASSWORD: 'postgres',
  POSTGRES_DB: 'web_be',
  ACCESS_TOKEN_SECRET: ACCESS_SECRET,
  REFRESH_TOKEN_SECRET: REFRESH_SECRET,
  MENU_PREVIEW_TOKEN_SECRET: MENU_PREVIEW_SECRET,
  PHOTOGRAMMETRY_PROVIDER: 'fake',
};

const S3_ENV = {
  STORAGE_DRIVER: 's3',
  S3_BUCKET: 'models',
  S3_PRIVATE_BUCKET: 'scan-photos',
  S3_ACCESS_KEY_ID: 'key-id',
  S3_SECRET_ACCESS_KEY: 'key-secret',
  S3_PUBLIC_BASE_URL:
    'https://project-ref.supabase.co/storage/v1/object/public/models',
};

const DATABASE_URL =
  'postgresql://postgres.project-ref:db-password-placeholder@aws-0-us-east-1.pooler.supabase.com:5432/postgres';

const {
  POSTGRES_HOST: _host,
  POSTGRES_PORT: _port,
  POSTGRES_USER: _user,
  POSTGRES_PASSWORD: _password,
  POSTGRES_DB: _db,
  ...WITHOUT_POSTGRES
} = BASE_ENV;

describe('envValidationSchema (database)', () => {
  it('accepts DATABASE_URL instead of the POSTGRES_* fields, with TLS and a small pool', () => {
    const { error } = envValidationSchema.validate({
      ...WITHOUT_POSTGRES,
      DATABASE_URL,
      DB_SSL: 'true',
      DB_POOL_MAX: '3',
    });

    expect(error).toBeUndefined();
  });

  it('names the missing POSTGRES_* fields when there is no DATABASE_URL', () => {
    expect(
      envValidationSchema.validate({ ...WITHOUT_POSTGRES, POSTGRES_HOST: 'db' })
        .error?.message,
    ).toContain(
      'Without DATABASE_URL the API requires POSTGRES_PORT, POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB',
    );
  });

  it('refuses a non-postgres DATABASE_URL without echoing it', () => {
    const url = 'mysql://user:secret-value@host/db';
    const message = errorOf({ DATABASE_URL: url });

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('secret-value');
  });

  it('refuses a DB_SSL other than true or false', () => {
    expect(errorOf({ DB_SSL: 'yes' })).toContain('DB_SSL');
  });
});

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
    expect(errorOf({ ...S3_ENV, S3_PRIVATE_BUCKET: '' })).toContain(
      'STORAGE_DRIVER=s3 requires S3_PRIVATE_BUCKET',
    );
  });

  it('refuses one bucket for both models and photos (the photos must stay private)', () => {
    expect(errorOf({ ...S3_ENV, S3_PRIVATE_BUCKET: 'models' })).toContain(
      'S3_PRIVATE_BUCKET must differ from S3_BUCKET',
    );
  });

  it('accepts the small-instance worker limits and refuses a zero', () => {
    expect(
      errorOf({
        SCAN_WORKER_CLAIM_BATCH_SIZE: '1',
        MODEL_WORKER_MAX_CONCURRENT_JOBS: '1',
        MODEL_WORKER_MAX_HEAP_MB: '256',
      }),
    ).toBeUndefined();
    expect(errorOf({ MODEL_WORKER_MAX_CONCURRENT_JOBS: '0' })).toContain(
      'MODEL_WORKER_MAX_CONCURRENT_JOBS',
    );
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

describe('envValidationSchema (menu preview secret)', () => {
  const { MENU_PREVIEW_TOKEN_SECRET: _secret, ...WITHOUT_PREVIEW_SECRET } =
    BASE_ENV;

  it('requires MENU_PREVIEW_TOKEN_SECRET', () => {
    expect(
      envValidationSchema.validate(WITHOUT_PREVIEW_SECRET).error?.message,
    ).toContain('MENU_PREVIEW_TOKEN_SECRET');
  });

  it('refuses the access or the refresh secret as the preview secret', () => {
    expect(errorOf({ MENU_PREVIEW_TOKEN_SECRET: ACCESS_SECRET })).toContain(
      'MENU_PREVIEW_TOKEN_SECRET',
    );
    expect(errorOf({ MENU_PREVIEW_TOKEN_SECRET: REFRESH_SECRET })).toContain(
      'MENU_PREVIEW_TOKEN_SECRET',
    );
  });

  it('refuses a short secret', () => {
    expect(errorOf({ MENU_PREVIEW_TOKEN_SECRET: 'short' })).toContain(
      'MENU_PREVIEW_TOKEN_SECRET',
    );
  });
});
