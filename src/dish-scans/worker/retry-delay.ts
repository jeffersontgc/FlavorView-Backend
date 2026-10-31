import { DISH_SCAN_WORKER } from '../../utils/constants.js';

const BACKOFF_FACTOR = 2;

// Exponential backoff of a failed step: 10 s, 20 s, 40 s, 80 s... capped at 10 min.
export const getRetryDelayMs = (attempt: number): number =>
  Math.min(
    DISH_SCAN_WORKER.RETRY_BASE_DELAY_MS * BACKOFF_FACTOR ** (attempt - 1),
    DISH_SCAN_WORKER.RETRY_MAX_DELAY_MS,
  );
