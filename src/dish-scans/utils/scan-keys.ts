export type ScanModelFormat = 'glb' | 'usdz';

export const buildScanPrefix = (scanUuid: string): string =>
  `scans/${scanUuid}`;

export const buildScanPhotosPrefix = (scanUuid: string): string =>
  `${buildScanPrefix(scanUuid)}/photos`;

export const buildScanPhotoKey = (scanUuid: string, index: number): string =>
  `${buildScanPhotosPrefix(scanUuid)}/${index}.jpg`;

// Public models: never under `/photos` (that path is not served).
export const buildScanModelKey = (
  scanUuid: string,
  format: ScanModelFormat,
): string => `${buildScanPrefix(scanUuid)}/model.${format}`;
