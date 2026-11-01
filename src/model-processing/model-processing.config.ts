import { registerAs } from '@nestjs/config';
import { MODEL_PROCESSING } from '../utils/constants.js';

const WINDOWS_PLATFORM = 'win32';
// The Windows launcher picks the newest installed Python; elsewhere
// (Linux servers such as Render, macOS) the interpreter is python3.
const WINDOWS_PYTHON_BIN = 'py';
const POSIX_PYTHON_BIN = 'python3';

export const resolveUsdPythonBin = (
  configuredBin: string | undefined,
  platform: NodeJS.Platform,
): string =>
  configuredBin?.trim() ||
  (platform === WINDOWS_PLATFORM ? WINDOWS_PYTHON_BIN : POSIX_PYTHON_BIN);

const readPositiveInteger = (
  value: string | undefined,
  fallback: number,
): number => (value ? Number(value) : fallback);

// Formats already validated at boot (env.validation.ts).
export const modelProcessingConfig = registerAs('modelProcessing', () => ({
  // Python interpreter with `usd-core` installed (USDZ converter).
  usdPythonBin: resolveUsdPythonBin(
    process.env.USD_PYTHON_BIN,
    process.platform,
  ),
  // Small instances (Render free, 512 MB) run one worker with a smaller heap.
  workerMaxConcurrentJobs: readPositiveInteger(
    process.env.MODEL_WORKER_MAX_CONCURRENT_JOBS,
    MODEL_PROCESSING.WORKER_MAX_CONCURRENT_JOBS,
  ),
  workerMaxHeapMb: readPositiveInteger(
    process.env.MODEL_WORKER_MAX_HEAP_MB,
    MODEL_PROCESSING.WORKER_MAX_HEAP_MB,
  ),
}));

export type ModelProcessingConfig = ReturnType<typeof modelProcessingConfig>;
