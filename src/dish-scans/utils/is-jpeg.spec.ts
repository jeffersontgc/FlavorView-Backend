import { isJpeg } from './is-jpeg.js';
import {
  buildScanModelKey,
  buildScanPhotoKey,
  buildScanPhotosPrefix,
  buildScanPrefix,
} from './scan-keys.js';

describe('isJpeg', () => {
  it('accepts the JPEG start-of-image marker', () => {
    expect(isJpeg(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe(true);
  });

  it.each([
    ['a PNG', [0x89, 0x50, 0x4e, 0x47, 0x0d]],
    ['a GIF', [0x47, 0x49, 0x46, 0x38, 0x39]],
    ['only the marker, no data', [0xff, 0xd8, 0xff]],
    ['an empty file', []],
  ])('refuses %s', (_case, bytes) => {
    expect(isJpeg(Buffer.from(bytes))).toBe(false);
  });
});

describe('scan keys', () => {
  const uuid = '6b7e2a35-4a0e-4c1b-9d36-1f0e8b4f7a21';

  it('keeps photos under their private folder and models outside it', () => {
    expect(buildScanPrefix(uuid)).toBe(`scans/${uuid}`);
    expect(buildScanPhotosPrefix(uuid)).toBe(`scans/${uuid}/photos`);
    expect(buildScanPhotoKey(uuid, 12)).toBe(`scans/${uuid}/photos/12.jpg`);
    expect(buildScanModelKey(uuid, 'glb')).toBe(`scans/${uuid}/model.glb`);
    expect(buildScanModelKey(uuid, 'usdz')).not.toContain('/photos');
  });
});
