import { PRIVATE_KEY_SEGMENT } from '../../storage/storage-key.js';

export type ScanModelFormat = 'glb' | 'usdz';

export const buildScanPrefix = (scanUuid: string): string =>
  `scans/${scanUuid}`;

export const buildScanPhotosPrefix = (scanUuid: string): string =>
  `${buildScanPrefix(scanUuid)}/${PRIVATE_KEY_SEGMENT}`;

export const buildScanPhotoKey = (scanUuid: string, index: number): string =>
  `${buildScanPhotosPrefix(scanUuid)}/${index}.jpg`;

// Public models: never under the private `photos` folder.
export const buildScanModelKey = (
  scanUuid: string,
  format: ScanModelFormat,
): string => `${buildScanPrefix(scanUuid)}/model.${format}`;
