import {
  detectImageFormat,
  hasDeclaredFormatMismatch,
} from './image-format.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const buildRiff = (tag: string) =>
  Buffer.concat([
    Buffer.from('RIFF', 'latin1'),
    Buffer.alloc(4),
    Buffer.from(tag, 'latin1'),
  ]);

describe('detectImageFormat', () => {
  it('reads the format from the magic bytes', () => {
    expect([JPEG, PNG, buildRiff('WEBPVP8 ')].map(detectImageFormat)).toEqual([
      'jpeg',
      'png',
      'webp',
    ]);
  });

  it('knows nothing else (GIF, SVG, a RIFF that is not WebP, empty)', () => {
    const inputs = [
      Buffer.from('GIF89a'),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      buildRiff('AVI LIST'),
      Buffer.alloc(0),
    ];
    expect(inputs.map(detectImageFormat)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('hasDeclaredFormatMismatch', () => {
  it('flags a PNG declared as JPEG by its type or its extension', () => {
    expect(
      hasDeclaredFormatMismatch('png', {
        mimeType: 'image/jpeg',
        fileName: 'logo.jpg',
      }),
    ).toBe(true);
    expect(
      hasDeclaredFormatMismatch('png', {
        mimeType: 'application/octet-stream',
        fileName: 'logo.JPG',
      }),
    ).toBe(true);
    expect(
      hasDeclaredFormatMismatch('png', {
        mimeType: 'image/jpeg',
        fileName: 'logo',
      }),
    ).toBe(true);
  });

  it('accepts matching or generic declarations', () => {
    expect(
      hasDeclaredFormatMismatch('jpeg', {
        mimeType: 'image/jpeg',
        fileName: 'foto.jpeg',
      }),
    ).toBe(false);
    expect(
      hasDeclaredFormatMismatch('webp', {
        mimeType: 'application/octet-stream',
        fileName: 'blob',
      }),
    ).toBe(false);
    expect(hasDeclaredFormatMismatch('png', {})).toBe(false);
  });
});
