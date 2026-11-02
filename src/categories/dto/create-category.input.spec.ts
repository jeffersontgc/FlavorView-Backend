import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CATEGORY_ICONS } from '../../utils/constants.js';
import { CreateCategoryInput } from './create-category.input.js';
import { UpdateCategoryInput } from './update-category.input.js';

const validationOptions = {
  whitelist: true,
  forbidNonWhitelisted: true,
} as const;

const createErrorsOf = (payload: object) =>
  validate(
    plainToInstance(CreateCategoryInput, { name: 'Bebidas', ...payload }),
    validationOptions,
  );

const updateErrorsOf = (payload: object) =>
  validate(plainToInstance(UpdateCategoryInput, payload), validationOptions);

describe('category icon', () => {
  it('accepts an icon of the allowed list', async () => {
    await expect(createErrorsOf({ icon: 'coffee' })).resolves.toEqual([]);
    await expect(updateErrorsOf({ icon: 'coffee' })).resolves.toEqual([]);
  });

  it('accepts every icon of the list', async () => {
    for (const icon of CATEGORY_ICONS) {
      expect(await createErrorsOf({ icon })).toEqual([]);
    }
  });

  it('rejects an icon outside the list', async () => {
    const errors = await createErrorsOf({ icon: 'rocket' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('icon');
    expect(await updateErrorsOf({ icon: 'rocket' })).not.toEqual([]);
  });

  it('lets the icon be omitted', async () => {
    await expect(createErrorsOf({})).resolves.toEqual([]);
    await expect(updateErrorsOf({})).resolves.toEqual([]);
  });

  it('lets an update send null to remove the icon', async () => {
    await expect(updateErrorsOf({ icon: null })).resolves.toEqual([]);
  });
});
