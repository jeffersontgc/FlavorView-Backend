import { defineConfig } from 'vitest/config';
import { buildE2eEnv } from './test/support/e2e-env.js';

const E2E_TEST_TIMEOUT_MS = 60_000;
const E2E_HOOK_TIMEOUT_MS = 120_000;

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Creates and migrates the dedicated `<db>_test` database (never the dev one).
    globalSetup: ['./test/support/global-setup.ts'],
    env: buildE2eEnv(),
    // One database for every file: files run one after the other.
    fileParallelism: false,
    testTimeout: E2E_TEST_TIMEOUT_MS,
    hookTimeout: E2E_HOOK_TIMEOUT_MS,
  },
});
