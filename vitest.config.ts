import { defineConfig } from 'vitest/config';

// The model-processing specs keep the CPU busy (Draco, sharp, usd-core): the
// default 5 s / 10 s would make unrelated specs flaky while they run.
const UNIT_TIMEOUT_MS = 30_000;

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    testTimeout: UNIT_TIMEOUT_MS,
    hookTimeout: UNIT_TIMEOUT_MS,
  },
});
