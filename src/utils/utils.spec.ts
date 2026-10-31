import { COLUMN_LENGTH } from './constants.js';
import { buildUniqueSlug, createSlug, SLUG_PATTERN } from './utils.js';

describe('createSlug', () => {
  it('removes accents and joins words with single dashes', () => {
    expect(createSlug('Café Ñandú')).toBe('cafe-nandu');
    expect(createSlug('  La Cocina de Ana!! ')).toBe('la-cocina-de-ana');
    expect(createSlug('Bar & Grill -- 24/7')).toBe('bar-grill-24-7');
  });

  it('always yields a valid slug within the column size', () => {
    const slug = createSlug(`${'Restaurante '.repeat(30)}Final`);
    expect(slug.length).toBeLessThanOrEqual(COLUMN_LENGTH.SLUG);
    expect(slug).toMatch(SLUG_PATTERN);
  });

  it('returns an empty string when nothing is left', () => {
    expect(createSlug('¡¡!!')).toBe('');
  });
});

describe('buildUniqueSlug', () => {
  const uuid = 'abcdef12-3456-4789-8abc-def012345678';

  it('uses the name slug when it is free', async () => {
    await expect(buildUniqueSlug('Entradas', uuid, async () => false)).resolves.toBe('entradas');
  });

  it('appends a piece of the uuid when the slug is taken', async () => {
    await expect(buildUniqueSlug('Entradas', uuid, async () => true)).resolves.toBe('entradas-abcdef');
  });

  it('falls back to the uuid piece for a name with nothing usable', async () => {
    await expect(buildUniqueSlug('¡¡!!', uuid, async () => false)).resolves.toBe('abcdef');
  });
});
