import { zipSync } from 'fflate';
import { buildZip } from '../../../test/support/zip-fixtures.js';
import { inspectUsdzLayout } from './usdz-layout.js';

const LAYER = { name: 'model.usdc', data: Buffer.from('PXR-USDC crate') };
const TEXTURE = {
  name: 'textures/texture_0.jpg',
  data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
};

describe('inspectUsdzLayout', () => {
  it('accepts a package whose root layer comes first, stored and 64-byte aligned', () => {
    const layout = inspectUsdzLayout(buildZip([LAYER, TEXTURE]));

    expect(layout.problems).toEqual([]);
    expect(layout.entries.map((entry) => entry.name)).toEqual([
      'model.usdc',
      'textures/texture_0.jpg',
    ]);
    expect(layout.entries.every((entry) => entry.dataOffset % 64 === 0)).toBe(
      true,
    );
  });

  it('flags a compressed entry', () => {
    expect(
      inspectUsdzLayout(buildZip([LAYER, { ...TEXTURE, isCompressed: true }]))
        .problems,
    ).toEqual(['textures/texture_0.jpg is compressed']);
  });

  it('flags entries that are not 64-byte aligned', () => {
    expect(
      inspectUsdzLayout(buildZip([LAYER, TEXTURE], { isAligned: false }))
        .problems,
    ).toEqual(expect.arrayContaining(['model.usdc is not 64-byte aligned']));
  });

  it('flags a package whose first entry is not a USD layer', () => {
    expect(inspectUsdzLayout(buildZip([TEXTURE, LAYER])).problems).toEqual([
      'the first entry is not a USD layer (textures/texture_0.jpg)',
    ]);
  });

  it('flags a regular deflated zip', () => {
    const zip = Buffer.from(
      zipSync(
        { 'model.usda': new Uint8Array(Buffer.from('#usda 1.0\n'.repeat(50))) },
        { level: 9 },
      ),
    );

    expect(inspectUsdzLayout(zip).problems).toContain(
      'model.usda is compressed',
    );
  });

  it('answers "not a zip archive" for anything else', () => {
    expect(
      inspectUsdzLayout(Buffer.from('glTF binary, not a zip at all')).problems,
    ).toEqual(['not a zip archive']);
  });

  it('reports a broken central directory instead of throwing', () => {
    const zip = buildZip([LAYER]);
    zip.writeUInt32LE(0, zip.length - 6);
    zip.writeUInt32LE(0xdeadbeef, 0);

    expect(inspectUsdzLayout(zip).problems[0]).toMatch(
      /bad (central directory|local) header/,
    );
  });
});
