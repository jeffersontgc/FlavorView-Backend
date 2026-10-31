import { COLUMN_LENGTH } from './constants.js';
import { createSlug, SLUG_PATTERN } from './utils.js';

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
