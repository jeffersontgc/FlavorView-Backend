import { COLUMN_LENGTH } from './constants.js';

// Lower-case words joined by single dashes (`la-cocina-de-ana`).
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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
