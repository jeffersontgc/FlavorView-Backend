import { COLUMN_LENGTH, SLUG_SUFFIX_LENGTH } from './constants.js';

// Lower-case words joined by single dashes (`la-cocina-de-ana`).
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// '#' followed by six hex digits (`#1A2B3C`).
export const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

const DIACRITICS = /[̀-ͯ]/g;
const NON_SLUG_CHARACTERS = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;

/**
 * URL slug of a name: accents removed ("Café Ñandú" → "cafe-nandu"), anything
 * else turned into single dashes, cut to the slug column size.
 */
export const createSlug = (name: string): string =>
  name
    .normalize('NFD')
    .replace(DIACRITICS, '')
    .toLowerCase()
    .replace(NON_SLUG_CHARACTERS, '-')
    .replace(EDGE_DASHES, '')
    .slice(0, COLUMN_LENGTH.SLUG)
    .replace(EDGE_DASHES, '');

/**
 * Slug from a name, unique in its scope (`isTaken` decides the scope: every
 * restaurant, or the categories of one restaurant). When taken, a piece of the
 * new record's uuid is appended; a name with nothing usable gets that piece.
 */
export const buildUniqueSlug = async (
  name: string,
  uuid: string,
  isTaken: (slug: string) => Promise<boolean>,
): Promise<string> => {
  const suffix = uuid.slice(0, SLUG_SUFFIX_LENGTH);
  const slug = createSlug(name) || suffix;
  if (!(await isTaken(slug))) return slug;
  const maxBaseLength = COLUMN_LENGTH.SLUG - SLUG_SUFFIX_LENGTH - 1;
  return `${slug.slice(0, maxBaseLength).replace(EDGE_DASHES, '')}-${suffix}`;
};
