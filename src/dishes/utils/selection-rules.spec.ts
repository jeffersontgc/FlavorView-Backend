import { BadRequestException } from '@nestjs/common';
import { DISH_OPTION_MESSAGES } from '../../utils/constants.js';
import { assertSelectionRules, buildSelectionRules, mergeSelectionRules } from './selection-rules.js';

describe('selection rules', () => {
  it('builds sensible defaults', () => {
    expect(buildSelectionRules({})).toEqual({ isRequired: false, minSelections: 0, maxSelections: 1 });
    expect(buildSelectionRules({ isRequired: true })).toEqual({ isRequired: true, minSelections: 1, maxSelections: 1 });
    expect(buildSelectionRules({ isRequired: true, minSelections: 2 })).toEqual({
      isRequired: true,
      minSelections: 2,
      maxSelections: 2,
    });
  });

  it('merges the changes with the stored rules', () => {
    const stored = { isRequired: false, minSelections: 0, maxSelections: 3 };
    expect(mergeSelectionRules(stored, { maxSelections: 5 })).toEqual({ ...stored, maxSelections: 5 });
  });

  it('accepts consistent rules', () => {
    expect(() => assertSelectionRules({ isRequired: true, minSelections: 1, maxSelections: 2 })).not.toThrow();
    expect(() => assertSelectionRules({ isRequired: false, minSelections: 0, maxSelections: 3 })).not.toThrow();
  });

  it('refuses a minimum above the maximum', () => {
    expect(() => assertSelectionRules({ isRequired: true, minSelections: 3, maxSelections: 2 })).toThrow(
      new BadRequestException(DISH_OPTION_MESSAGES.MIN_ABOVE_MAX),
    );
  });

  it('keeps "required" and "at least one choice" in agreement', () => {
    expect(() => assertSelectionRules({ isRequired: true, minSelections: 0, maxSelections: 1 })).toThrow(
      new BadRequestException(DISH_OPTION_MESSAGES.REQUIRED_WITHOUT_MIN),
    );
    expect(() => assertSelectionRules({ isRequired: false, minSelections: 1, maxSelections: 1 })).toThrow(
      new BadRequestException(DISH_OPTION_MESSAGES.MIN_WITHOUT_REQUIRED),
    );
  });
});
