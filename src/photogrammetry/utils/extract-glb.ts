import { unzipSync } from 'fflate';

// First 4 bytes of every binary glTF ("glTF", little endian 0x46546C67).
const GLB_MAGIC = 'glTF';
const GLB_EXTENSION = '.glb';
// Zip local file header signature "PK\x03\x04".
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;

export const isGlb = (buffer: Buffer): boolean =>
  buffer.subarray(0, GLB_MAGIC.length).toString('latin1') === GLB_MAGIC;

const isZip = (buffer: Buffer): boolean =>
  ZIP_MAGIC.every((byte, position) => buffer[position] === byte);

/**
 * The .glb inside a provider download: the buffer itself when it already is a
 * .glb, or the first `.glb` entry of a zip. Null when there is none.
 */
export const extractGlb = (download: Buffer): Buffer | null => {
  if (isGlb(download)) return download;
  if (!isZip(download)) return null;

  const entries = unzipSync(new Uint8Array(download), {
    filter: (file) => file.name.toLowerCase().endsWith(GLB_EXTENSION),
  });
  const glb = Object.values(entries).find((content) =>
    isGlb(Buffer.from(content)),
  );
  return glb ? Buffer.from(glb) : null;
};
