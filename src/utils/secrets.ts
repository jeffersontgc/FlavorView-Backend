import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string): Buffer =>
  createHash('sha256').update(value).digest();

// Constant-time comparison (hashing first evens out the lengths). An empty secret never matches.
export const secretsMatch = (received: string, expected: string): boolean =>
  expected.length > 0 && timingSafeEqual(digest(received), digest(expected));
