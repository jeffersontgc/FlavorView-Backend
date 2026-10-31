// ZIP structures (PKWARE APPNOTE 4.3): end of central directory, central
// directory file header and local file header.
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const END_OF_CENTRAL_DIRECTORY_MIN_BYTES = 22;
const MAX_ZIP_COMMENT_BYTES = 0xffff;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const LOCAL_HEADER_BYTES = 30;
const COMPRESSION_STORED = 0;

// USDZ rules (https://openusd.org/release/spec_usdz.html).
const USDZ_DATA_ALIGNMENT_BYTES = 64;
const USD_LAYER_PATTERN = /\.usd[ac]?$/i;

export interface UsdzEntry {
  name: string;
  compressionMethod: number;
  dataOffset: number;
  sizeBytes: number;
}

export interface UsdzLayout {
  entries: UsdzEntry[];
  // Rule violations; empty when the package is valid.
  problems: string[];
}

const findEndOfCentralDirectory = (zip: Buffer): number => {
  const lowestStart = Math.max(
    0,
    zip.length - END_OF_CENTRAL_DIRECTORY_MIN_BYTES - MAX_ZIP_COMMENT_BYTES,
  );
  for (
    let offset = zip.length - END_OF_CENTRAL_DIRECTORY_MIN_BYTES;
    offset >= lowestStart;
    offset--
  ) {
    if (zip.readUInt32LE(offset) === END_OF_CENTRAL_DIRECTORY_SIGNATURE)
      return offset;
  }
  return -1;
};

const readEntries = (zip: Buffer, endOffset: number): UsdzEntry[] => {
  const entryCount = zip.readUInt16LE(endOffset + 10);
  let headerOffset = zip.readUInt32LE(endOffset + 16);
  const entries: UsdzEntry[] = [];
  for (let i = 0; i < entryCount; i++) {
    if (zip.readUInt32LE(headerOffset) !== CENTRAL_HEADER_SIGNATURE)
      throw new Error(`bad central directory header at ${headerOffset}`);
    const nameLength = zip.readUInt16LE(headerOffset + 28);
    const extraLength = zip.readUInt16LE(headerOffset + 30);
    const commentLength = zip.readUInt16LE(headerOffset + 32);
    const localOffset = zip.readUInt32LE(headerOffset + 42);
    if (zip.readUInt32LE(localOffset) !== LOCAL_HEADER_SIGNATURE)
      throw new Error(`bad local header at ${localOffset}`);
    entries.push({
      name: zip.toString(
        'utf8',
        headerOffset + CENTRAL_HEADER_BYTES,
        headerOffset + CENTRAL_HEADER_BYTES + nameLength,
      ),
      compressionMethod: zip.readUInt16LE(headerOffset + 10),
      dataOffset:
        localOffset +
        LOCAL_HEADER_BYTES +
        zip.readUInt16LE(localOffset + 26) +
        zip.readUInt16LE(localOffset + 28),
      sizeBytes: zip.readUInt32LE(headerOffset + 20),
    });
    headerOffset +=
      CENTRAL_HEADER_BYTES + nameLength + extraLength + commentLength;
  }
  return entries.sort((left, right) => left.dataOffset - right.dataOffset);
};

/**
 * Reads the zip layout of a .usdz and lists what AR Quick Look would reject:
 * the first file must be the root USD layer, and every file must be stored
 * uncompressed with its data starting on a 64-byte boundary.
 */
export const inspectUsdzLayout = (usdz: Buffer): UsdzLayout => {
  const endOffset = findEndOfCentralDirectory(usdz);
  if (endOffset < 0) return { entries: [], problems: ['not a zip archive'] };

  let entries: UsdzEntry[];
  try {
    entries = readEntries(usdz, endOffset);
  } catch (error) {
    return {
      entries: [],
      problems: [error instanceof Error ? error.message : String(error)],
    };
  }

  const problems: string[] = [];
  if (!entries[0] || !USD_LAYER_PATTERN.test(entries[0].name))
    problems.push(`the first entry is not a USD layer (${entries[0]?.name})`);
  for (const entry of entries) {
    if (entry.compressionMethod !== COMPRESSION_STORED)
      problems.push(`${entry.name} is compressed`);
    if (entry.dataOffset % USDZ_DATA_ALIGNMENT_BYTES !== 0)
      problems.push(`${entry.name} is not 64-byte aligned`);
  }
  return { entries, problems };
};
