import { SCAN_TEXTURE_STAGE } from '../../utils/constants.js';
import { DishScanStatus } from '../../utils/enums/dish-scans.js';

// User-facing step (1-5) of the "processing" screen, derived from the status.
const STAGE_BY_STATUS: Record<DishScanStatus, number> = {
  [DishScanStatus.CAPTURING]: 1,
  [DishScanStatus.UPLOADING]: 1,
  [DishScanStatus.QUEUED]: 1,
  [DishScanStatus.PROCESSING]: 2,
  [DishScanStatus.OPTIMIZING]: 4,
  [DishScanStatus.READY]: 5,
  [DishScanStatus.APPLIED]: 5,
  [DishScanStatus.FAILED]: 1,
  [DishScanStatus.DISCARDED]: 1,
};

// "Pintando texturas": the provider has no separate texture status.
const TEXTURE_STAGE = 3;

export interface ScanStageInput {
  status: DishScanStatus;
  providerProgress: number | null;
  processingStartedAt: Date | null;
}

const isPaintingTextures = (scan: ScanStageInput, now: Date): boolean => {
  if (scan.providerProgress !== null) {
    return scan.providerProgress >= SCAN_TEXTURE_STAGE.MIN_PROGRESS;
  }
  return (
    scan.processingStartedAt !== null &&
    now.getTime() - scan.processingStartedAt.getTime() >
      SCAN_TEXTURE_STAGE.MIN_ELAPSED_MS
  );
};

/**
 * Processing is step 2 ("Armando la forma") until the provider reports half
 * its progress or, without a progress, until it has run 10 minutes; then
 * step 3 ("Pintando texturas").
 */
export const getScanStage = (scan: ScanStageInput, now = new Date()): number =>
  scan.status === DishScanStatus.PROCESSING && isPaintingTextures(scan, now)
    ? TEXTURE_STAGE
    : STAGE_BY_STATUS[scan.status];
