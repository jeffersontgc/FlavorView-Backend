import { DISH_SCAN_WORKER } from '../../utils/constants.js';
import { getRetryDelayMs } from './retry-delay.js';

describe('getRetryDelayMs', () => {
  it('doubles from 10 s on each attempt', () => {
    expect([1, 2, 3, 4].map(getRetryDelayMs)).toEqual([
      10_000, 20_000, 40_000, 80_000,
    ]);
  });

  it('never waits more than 10 minutes', () => {
    expect(getRetryDelayMs(20)).toBe(DISH_SCAN_WORKER.RETRY_MAX_DELAY_MS);
  });
});
