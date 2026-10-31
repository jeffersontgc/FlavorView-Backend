// SOI marker followed by the first marker's 0xFF: every JPEG starts with these.
const JPEG_MAGIC_BYTES = [0xff, 0xd8, 0xff] as const;

// Sniffs the content: the declared mimetype or file name proves nothing.
export const isJpeg = (buffer: Buffer): boolean =>
  buffer.length > JPEG_MAGIC_BYTES.length &&
  JPEG_MAGIC_BYTES.every((byte, position) => buffer[position] === byte);
