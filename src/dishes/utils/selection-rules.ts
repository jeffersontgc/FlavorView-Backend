import { BadRequestException } from '@nestjs/common';
import { DISH_OPTION_MESSAGES } from '../../utils/constants.js';

export interface SelectionRules {
  isRequired: boolean;
  minSelections: number;
  maxSelections: number;
}

/**
 * Rules of a new option from what was sent: optional by default, a required
 * option asks for at least one choice, and the maximum is never below the
 * minimum or 1.
 */
export const buildSelectionRules = (input: Partial<SelectionRules>): SelectionRules => {
  const isRequired = input.isRequired ?? false;
  const minSelections = input.minSelections ?? (isRequired ? 1 : 0);
  return {
    isRequired,
    minSelections,
    maxSelections: input.maxSelections ?? Math.max(1, minSelections),
  };
};

// Rules of an option after an update: the stored ones with what was sent.
export const mergeSelectionRules = (
  current: SelectionRules,
  changes: Partial<SelectionRules>,
): SelectionRules => ({
  isRequired: changes.isRequired ?? current.isRequired,
  minSelections: changes.minSelections ?? current.minSelections,
  maxSelections: changes.maxSelections ?? current.maxSelections,
});

/**
 * "Required" and "at least one choice" mean the same thing, so they must
 * agree, and the minimum cannot exceed the maximum (also a database CHECK).
 */
export const assertSelectionRules = ({ isRequired, minSelections, maxSelections }: SelectionRules): void => {
  if (minSelections > maxSelections) {
    throw new BadRequestException(DISH_OPTION_MESSAGES.MIN_ABOVE_MAX);
  }
  if (isRequired && minSelections < 1) {
    throw new BadRequestException(DISH_OPTION_MESSAGES.REQUIRED_WITHOUT_MIN);
  }
  if (!isRequired && minSelections > 0) {
    throw new BadRequestException(DISH_OPTION_MESSAGES.MIN_WITHOUT_REQUIRED);
  }
};
