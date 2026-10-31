import { parseDurationMs } from './date.js';

describe('parseDurationMs', () => {
  it('reads JWT-style durations', () => {
    expect(parseDurationMs('15m')).toBe(900_000);
    expect(parseDurationMs('7d')).toBe(604_800_000);
    expect(parseDurationMs('2 hours')).toBe(7_200_000);
    expect(parseDurationMs('30')).toBe(30_000);
  });

  it('returns null for what it cannot read', () => {
    expect(parseDurationMs('soon')).toBeNull();
    expect(parseDurationMs('5 fortnights')).toBeNull();
    expect(parseDurationMs('0s')).toBeNull();
    expect(parseDurationMs(undefined)).toBeNull();
  });
});
