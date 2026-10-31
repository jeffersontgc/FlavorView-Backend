import type { ValueTransformer } from 'typeorm';

// `pg` returns NUMERIC columns as strings to avoid losing precision; prices and
// rates fit a JS number, so they are exposed as numbers.
export const decimalTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};
