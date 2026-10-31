// Minimal PKWARE zip writer for layout tests: the entries are written as
// given (no real compression), with optional 64-byte data alignment.
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_BYTES = 22;
const STORED = 0;
const DEFLATED = 8;
const USDZ_ALIGNMENT = 64;

export interface ZipEntryFixture {
  name: string;
  data: Buffer;
  isCompressed?: boolean;
}

export const buildZip = (
  entries: ZipEntryFixture[],
  { isAligned = true } = {},
): Buffer => {
  const parts: Buffer[] = [];
  const centralHeaders: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const unpaddedDataStart = offset + LOCAL_HEADER_BYTES + name.length;
    const padding = isAligned
      ? (USDZ_ALIGNMENT - (unpaddedDataStart % USDZ_ALIGNMENT)) % USDZ_ALIGNMENT
      : 1;
    const extra = Buffer.alloc(padding);
    const method = entry.isCompressed ? DEFLATED : STORED;

    const local = Buffer.alloc(LOCAL_HEADER_BYTES);
    local.writeUInt32LE(LOCAL_HEADER_SIGNATURE, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(extra.length, 28);

    const central = Buffer.alloc(CENTRAL_HEADER_BYTES);
    central.writeUInt32LE(CENTRAL_HEADER_SIGNATURE, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralHeaders.push(central, name);

    parts.push(local, name, extra, entry.data);
    offset += local.length + name.length + extra.length + entry.data.length;
  }

  const centralDirectory = Buffer.concat(centralHeaders);
  const end = Buffer.alloc(END_BYTES);
  end.writeUInt32LE(END_SIGNATURE, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralDirectory, end]);
};
