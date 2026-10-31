import { zipSync } from 'fflate';
import { extractGlb, isGlb } from './extract-glb.js';

const GLB = Buffer.concat([Buffer.from('glTF'), Buffer.from([2, 0, 0, 0, 7])]);

describe('extractGlb', () => {
  it('returns a raw .glb as it is', () => {
    expect(extractGlb(GLB)).toBe(GLB);
  });

  it('returns the .glb entry of a zip, whatever the case of its extension', () => {
    const zip = Buffer.from(
      zipSync({
        'notes.txt': new Uint8Array([1]),
        'model/3DModel.GLB': new Uint8Array(GLB),
      }),
    );

    expect(extractGlb(zip)).toEqual(GLB);
  });

  it('ignores a .glb entry whose content is not a glTF binary', () => {
    const zip = Buffer.from(
      zipSync({ 'fake.glb': new Uint8Array([1, 2, 3, 4]) }),
    );

    expect(extractGlb(zip)).toBeNull();
  });

  it('answers null for a zip without a .glb and for anything else', () => {
    expect(
      extractGlb(Buffer.from(zipSync({ 'model.obj': new Uint8Array([1]) }))),
    ).toBeNull();
    expect(extractGlb(Buffer.from('<html>error</html>'))).toBeNull();
    expect(extractGlb(Buffer.alloc(0))).toBeNull();
  });

  it('recognises the glTF magic', () => {
    expect(isGlb(GLB)).toBe(true);
    expect(isGlb(Buffer.from('gltf'))).toBe(false);
  });
});
