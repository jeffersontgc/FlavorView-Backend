const MS_PER_UNIT: ReadonlyArray<[RegExp, number]> = [
  [/^(ms|msecs?|milliseconds?)$/, 1],
  [/^(s|secs?|seconds?)$/, 1_000],
  [/^(m|mins?|minutes?)$/, 60_000],
  [/^(h|hrs?|hours?)$/, 3_600_000],
  [/^(d|days?)$/, 86_400_000],
  [/^(w|weeks?)$/, 604_800_000],
];

const DURATION_PATTERN = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\s*$/i;

/**
 * Milliseconds of a duration written like a JWT `expiresIn` ("15m", "7d",
 * "2 hours"); a bare number is seconds. Null when it cannot be read or is not
 * positive.
 */
export const parseDurationMs = (duration: string | undefined | null): number | null => {
  if (typeof duration !== 'string') return null;
  const match = DURATION_PATTERN.exec(duration);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const msPerUnit =
    unit === '' ? 1_000 : MS_PER_UNIT.find(([pattern]) => pattern.test(unit))?.[1];
  return msPerUnit && amount > 0 ? amount * msPerUnit : null;
};

export const addMilliseconds = (date: Date, milliseconds: number): Date =>
  new Date(date.getTime() + milliseconds);

// JWT `iat`/`exp` are whole seconds since the epoch.
export const toEpochSeconds = (date: Date): number => Math.floor(date.getTime() / 1000);
