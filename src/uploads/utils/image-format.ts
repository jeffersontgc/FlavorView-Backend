export type ImageFormat = 'jpeg' | 'png' | 'webp';

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
// RIFF container: "RIFF", 4 bytes of size, then "WEBP".
const RIFF_TAG = 'RIFF';
const WEBP_TAG = 'WEBP';
const WEBP_TAG_OFFSET = 8;
const WEBP_HEADER_LENGTH = 12;

const FORMATS_BY_MIME_TYPE: Record<string, ImageFormat> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/pjpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const FORMATS_BY_EXTENSION: Record<string, ImageFormat> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
};

const startsWith = (buffer: Buffer, signature: readonly number[]): boolean =>
  buffer.length >= signature.length &&
  signature.every((byte, position) => buffer[position] === byte);

// Sniffs the content: the declared type or file name proves nothing.
export const detectImageFormat = (buffer: Buffer): ImageFormat | undefined => {
  if (startsWith(buffer, JPEG_SIGNATURE)) return 'jpeg';
  if (startsWith(buffer, PNG_SIGNATURE)) return 'png';
  const isWebp =
    buffer.length >= WEBP_HEADER_LENGTH &&
    buffer.toString('latin1', 0, RIFF_TAG.length) === RIFF_TAG &&
    buffer.toString('latin1', WEBP_TAG_OFFSET, WEBP_HEADER_LENGTH) === WEBP_TAG;
  return isWebp ? 'webp' : undefined;
};

const readExtension = (fileName: string): string => {
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex === -1 ? '' : fileName.slice(dotIndex + 1).toLowerCase();
};

/**
 * A declared image type (MIME or extension) that names another format than the
 * bytes: a PNG renamed as .jpg. Generic declarations (octet-stream, no
 * extension) state nothing and never conflict.
 */
export const hasDeclaredFormatMismatch = (
  detected: ImageFormat,
  declared: { mimeType?: string; fileName?: string },
): boolean => {
  const fromMimeType = declared.mimeType
    ? FORMATS_BY_MIME_TYPE[declared.mimeType.toLowerCase()]
    : undefined;
  const fromExtension = declared.fileName
    ? FORMATS_BY_EXTENSION[readExtension(declared.fileName)]
    : undefined;
  return [fromMimeType, fromExtension].some(
    (format) => format !== undefined && format !== detected,
  );
};
