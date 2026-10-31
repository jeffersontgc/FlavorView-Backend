import { BadRequestException } from '@nestjs/common';
import { FIRST_SORT_ORDER } from './constants.js';

// Position after the last element of a list (`repository.maximum('sortOrder')`).
export const nextSortOrder = (lastSortOrder: number | null): number =>
  lastSortOrder === null ? FIRST_SORT_ORDER : lastSortOrder + 1;

/**
 * An update input may omit a NOT NULL column, never send it as null: GraphQL
 * lets nullable input fields carry an explicit null, which would otherwise
 * reach the database as a constraint error.
 */
export const assertNoNullFields = <T extends object>(
  args: T,
  requiredFields: readonly (keyof T)[],
): void => {
  const nullFields = requiredFields.filter((field) => args[field] === null);
  if (nullFields.length > 0) {
    throw new BadRequestException(`${nullFields.map(String).join(', ')} cannot be null`);
  }
};
