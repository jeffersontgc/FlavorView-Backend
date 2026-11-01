import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

const ENV_FILE_PATH = resolve(import.meta.dirname, '../../.env');
const TEST_DATABASE_SUFFIX = '_test';

// Where the e2e API stores scan photos and models (never the dev ./storage).
export const E2E_STORAGE_DIR = join(tmpdir(), 'web-be-e2e-storage');
export const E2E_FILES_BASE_URL = 'http://files.e2e.test/files';

// Secret of the calls from our own servers (BFF); a test value, never the one in .env.
export const E2E_INTERNAL_SECRET = 'e2e-internal-secret-0123456789abcdef-0123456789';

// Values of web-be/.env, read without copying them into process.env.
export const readDotEnv = (): Record<string, string | undefined> => {
  try {
    return parseEnv(readFileSync(ENV_FILE_PATH, 'utf8'));
  } catch {
    return {};
  }
};

// The dedicated `<db>_test` database, never the development one.
export const getTestDatabaseName = (): string => {
  const baseName =
    process.env.POSTGRES_DB ?? readDotEnv().POSTGRES_DB ?? 'web_be';
  return baseName.endsWith(TEST_DATABASE_SUFFIX)
    ? baseName
    : `${baseName}${TEST_DATABASE_SUFFIX}`;
};

/**
 * Process env of the e2e workers. It wins over web-be/.env (Nest's
 * ConfigModule never overrides a variable that is already set), so the tests
 * can never reach the development database, real KIRI or the hosted
 * telemetry collector.
 */
export const buildE2eEnv = (): Record<string, string> => ({
  NODE_ENV: 'test',
  // A hosted DATABASE_URL would win over the test database below.
  DATABASE_URL: '',
  POSTGRES_DB: getTestDatabaseName(),
  PHOTOGRAMMETRY_PROVIDER: 'fake',
  KIRI_API_KEY: '',
  // The worker is driven by hand in the tests, never by its timer.
  SCAN_WORKER_ENABLED: 'false',
  PUBLIC_API_URL: '',
  KIRI_WEBHOOK_SECRET: '',
  FAKE_PROVIDER_FAIL: '0',
  FAKE_PROVIDER_DOWNLOAD_FAILURES: '0',
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_DIR: E2E_STORAGE_DIR,
  STORAGE_LOCAL_PUBLIC_URL: E2E_FILES_BASE_URL,
  FLAVORVIEW_INTERNAL_SECRET: E2E_INTERNAL_SECRET,
  // Unreachable local port: the telemetry agent sends nothing anywhere.
  OBSERVE_ENDPOINT: 'http://127.0.0.1:9',
});
