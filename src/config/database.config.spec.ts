import { DB_POOL } from '../utils/constants.js';
import { databaseConfig } from './database.config.js';

const SUPABASE_URL =
  'postgresql://postgres.project-ref:placeholder@aws-0-us-east-1.pooler.supabase.com:5432/postgres';

describe('databaseConfig', () => {
  beforeEach(() => {
    vi.stubEnv('DATABASE_URL', undefined);
    vi.stubEnv('DB_SSL', undefined);
    vi.stubEnv('POSTGRES_SSL', undefined);
    vi.stubEnv('DB_POOL_MAX', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('has no URL in local development (the POSTGRES_* fields are used)', () => {
    vi.stubEnv('POSTGRES_HOST', 'localhost');

    expect(databaseConfig()).toMatchObject({
      url: undefined,
      host: 'localhost',
      isSslEnabled: false,
    });
  });

  it('reads DATABASE_URL, trimmed', () => {
    vi.stubEnv('DATABASE_URL', ` ${SUPABASE_URL} `);

    expect(databaseConfig().url).toBe(SUPABASE_URL);
  });

  it.each([
    ['DB_SSL', 'true', true],
    ['POSTGRES_SSL', 'true', true],
    ['DB_SSL', 'false', false],
  ])('turns TLS on from %s=%s: %s', (name, value, isSslEnabled) => {
    vi.stubEnv(name, value);

    expect(databaseConfig().isSslEnabled).toBe(isSslEnabled);
  });

  it('reads a small pool size, else the default', () => {
    expect(databaseConfig().poolMax).toBe(DB_POOL.DEFAULT_MAX);
    vi.stubEnv('DB_POOL_MAX', '3');
    expect(databaseConfig().poolMax).toBe(3);
  });
});
