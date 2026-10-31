import { BadRequestException } from '@nestjs/common';
import { assertNoNullFields } from './helpers.js';

// Shape of an update input as GraphQL can deliver it (explicit nulls allowed).
type UpdateInput = { name?: string | null; isActive?: boolean | null };

describe('assertNoNullFields', () => {
  const required = ['name', 'isActive'] as const satisfies readonly (keyof UpdateInput)[];

  it('accepts omitted and filled fields', () => {
    expect(() => assertNoNullFields<UpdateInput>({ name: 'Entradas' }, required)).not.toThrow();
    expect(() => assertNoNullFields<UpdateInput>({}, required)).not.toThrow();
  });

  it('names every required field sent as null', () => {
    expect(() => assertNoNullFields<UpdateInput>({ name: null, isActive: null }, required)).toThrow(
      new BadRequestException('name, isActive cannot be null'),
    );
  });
});
