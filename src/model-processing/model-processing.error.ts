import { DISH_SCAN_FAILURE_REASONS } from '../utils/constants.js';

export const MODEL_PROCESSING_ERROR_CODES = {
  // The input is not a readable glTF binary, or has no triangle mesh.
  MODEL_INVALID: 'MODEL_INVALID',
  // No budget step fits the files in MODEL_PROCESSING.MAX_OUTPUT_BYTES.
  MODEL_TOO_LARGE: 'MODEL_TOO_LARGE',
  // Python or its `usd-core` package is missing (an operations problem).
  USD_RUNTIME_MISSING: 'USD_RUNTIME_MISSING',
  // The packager produced a file AR Quick Look would reject.
  USDZ_INVALID: 'USDZ_INVALID',
  // The model worker thread crashed, ran out of memory or timed out.
  WORKER_FAILED: 'WORKER_FAILED',
} as const;

export type ModelProcessingErrorCode =
  (typeof MODEL_PROCESSING_ERROR_CODES)[keyof typeof MODEL_PROCESSING_ERROR_CODES];

interface ErrorPolicy {
  retryable: boolean;
  failureReason: string;
}

// A corrupt download may be a truncated transfer, a missing runtime can be
// installed while the scan waits, and a crashed worker may be transient: all
// are retried. The other two give the
// same result on every attempt.
const POLICY_BY_CODE: Record<ModelProcessingErrorCode, ErrorPolicy> = {
  MODEL_INVALID: {
    retryable: true,
    failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_INVALID,
  },
  MODEL_TOO_LARGE: {
    retryable: false,
    failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_TOO_LARGE,
  },
  USD_RUNTIME_MISSING: {
    retryable: true,
    failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING,
  },
  USDZ_INVALID: {
    retryable: false,
    failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING,
  },
  // Retried with backoff; the scan fails after the step's attempts run out.
  WORKER_FAILED: {
    retryable: true,
    failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING,
  },
};

/**
 * A model that could not be optimized or converted. Like PhotogrammetryError,
 * it tells the worker whether the step may run again and which Spanish
 * reason the owner sees when the scan fails.
 */
export class ModelProcessingError extends Error {
  readonly retryable: boolean;
  readonly failureReason: string;

  constructor(
    readonly code: ModelProcessingErrorCode,
    readonly detail: string,
    options?: ErrorOptions,
  ) {
    super(`${code}: ${detail}`, options);
    this.name = ModelProcessingError.name;
    this.retryable = POLICY_BY_CODE[code].retryable;
    this.failureReason = POLICY_BY_CODE[code].failureReason;
  }
}
