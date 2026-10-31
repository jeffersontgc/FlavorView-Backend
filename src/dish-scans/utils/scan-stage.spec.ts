import { SCAN_TEXTURE_STAGE } from '../../utils/constants.js';
import { DishScanStatus } from '../../utils/enums/dish-scans.js';
import { getScanStage } from './scan-stage.js';

const NOW = new Date('2026-10-31T12:00:00Z');
const startedMsAgo = (ms: number): Date => new Date(NOW.getTime() - ms);

const stageOf = (
  status: DishScanStatus,
  providerProgress: number | null = null,
  processingStartedAt: Date | null = null,
) => getScanStage({ status, providerProgress, processingStartedAt }, NOW);

describe('getScanStage', () => {
  it.each([
    [DishScanStatus.CAPTURING, 1],
    [DishScanStatus.UPLOADING, 1],
    [DishScanStatus.QUEUED, 1],
    [DishScanStatus.PROCESSING, 2],
    [DishScanStatus.OPTIMIZING, 4],
    [DishScanStatus.READY, 5],
    [DishScanStatus.APPLIED, 5],
    [DishScanStatus.FAILED, 1],
    [DishScanStatus.DISCARDED, 1],
  ])('maps %s to step %i', (status, stage) => {
    expect(stageOf(status)).toBe(stage);
  });

  it('shows "painting textures" (3) once the provider reports half its progress', () => {
    expect(
      stageOf(DishScanStatus.PROCESSING, SCAN_TEXTURE_STAGE.MIN_PROGRESS - 1),
    ).toBe(2);
    expect(
      stageOf(DishScanStatus.PROCESSING, SCAN_TEXTURE_STAGE.MIN_PROGRESS),
    ).toBe(3);
  });

  it('without a provider progress, moves to step 3 after a minute of processing (Task 10 timing)', () => {
    expect(stageOf(DishScanStatus.PROCESSING, null, startedMsAgo(59_000))).toBe(
      2,
    );
    expect(stageOf(DishScanStatus.PROCESSING, null, startedMsAgo(61_000))).toBe(
      3,
    );
  });

  it('trusts a reported progress over the elapsed time', () => {
    expect(
      stageOf(DishScanStatus.PROCESSING, 10, startedMsAgo(60 * 60_000)),
    ).toBe(2);
  });

  it('never applies the texture step outside processing', () => {
    expect(
      stageOf(DishScanStatus.OPTIMIZING, 100, startedMsAgo(60 * 60_000)),
    ).toBe(4);
    expect(stageOf(DishScanStatus.QUEUED, 100)).toBe(1);
  });
});
