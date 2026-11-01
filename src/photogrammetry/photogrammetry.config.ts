import { registerAs } from '@nestjs/config';
import { DISH_SCAN_WORKER } from '../utils/constants.js';

export type PhotogrammetryProviderName = 'kiri' | 'fake';

export const DEFAULT_FAKE_MODEL_PATH = 'test/fixtures/plate.glb';

const trimTrailingSlashes = (value: string): string =>
  value.replace(/\/+$/, '');

// Formats already validated at boot (env.validation.ts). The API key is only
// read here and sent in the Authorization header; it is never logged.
export const photogrammetryConfig = registerAs('photogrammetry', () => {
  const publicApiUrl = trimTrailingSlashes(
    process.env.PUBLIC_API_URL?.trim() ?? '',
  );
  return {
    provider: (process.env.PHOTOGRAMMETRY_PROVIDER ??
      'kiri') as PhotogrammetryProviderName,
    kiriApiKey: process.env.KIRI_API_KEY ?? '',
    // The KIRI webhook is only mounted when the API has a public URL.
    webhook: {
      isEnabled: publicApiUrl !== '',
      publicApiUrl,
      secret: process.env.KIRI_WEBHOOK_SECRET ?? '',
    },
    fake: {
      // Every fake job ends `failed`.
      shouldFailJobs: process.env.FAKE_PROVIDER_FAIL === '1',
      // The first N downloads of each fake job throw a retryable error.
      downloadFailures: Number(
        process.env.FAKE_PROVIDER_DOWNLOAD_FAILURES ?? 0,
      ),
      modelPath:
        process.env.FAKE_PROVIDER_MODEL_PATH?.trim() || DEFAULT_FAKE_MODEL_PATH,
    },
    // Off on API replicas that must not process scans.
    isWorkerEnabled: process.env.SCAN_WORKER_ENABLED !== 'false',
    // Scans claimed per tick: 1 on a small instance keeps one scan in memory.
    workerClaimBatchSize: Number(
      process.env.SCAN_WORKER_CLAIM_BATCH_SIZE ??
        DISH_SCAN_WORKER.CLAIM_BATCH_SIZE,
    ),
  };
});

export type PhotogrammetryConfig = ReturnType<typeof photogrammetryConfig>;
