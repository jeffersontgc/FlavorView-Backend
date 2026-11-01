import { join, resolve, sep } from 'node:path';

const KEY_PATTERN = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\/?$/;
const FORBIDDEN_SEGMENTS = ['.', '..'];

// Keys are built by the API; a malformed one is a bug, never user input.
export const assertValidStorageKey = (key: string): void => {
  const hasForbiddenSegment = key
    .split('/')
    .some((segment) => FORBIDDEN_SEGMENTS.includes(segment));
  if (!KEY_PATTERN.test(key) || hasForbiddenSegment) {
    throw new Error(`Invalid storage key: ${key}`);
  }
};

// Absolute path of a key inside `rootDir`; never outside it.
export const resolveKeyPath = (rootDir: string, key: string): string => {
  assertValidStorageKey(key);
  const root = resolve(rootDir);
  const target = resolve(join(root, key));
  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error(`Storage key escapes the root: ${key}`);
  }
  return target;
};

// Folder of the files that are never public (scan capture photos): the local
// driver refuses to serve it and the S3 driver keeps it in the private bucket.
export const PRIVATE_KEY_SEGMENT = 'photos';

export const isPrivateStorageKey = (key: string): boolean =>
  key.split('/').includes(PRIVATE_KEY_SEGMENT);
