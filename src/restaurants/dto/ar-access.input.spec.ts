import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AR_DISHES_LIMIT_MAX } from '../../utils/constants.js';
import { UpdateMyRestaurantInput } from './update-my-restaurant.input.js';
import { UpdateRestaurantInput } from './update-restaurant.input.js';

const validationOptions = { whitelist: true, forbidNonWhitelisted: true } as const;

const errorsOf = (payload: object) =>
  validate(plainToInstance(UpdateRestaurantInput, payload), validationOptions);

describe('AR access fields of the restaurant inputs', () => {
  it('lets root send the switch and a limit between 0 and the maximum', async () => {
    await expect(errorsOf({ arDishesActive: true, arDishesLimit: 20 })).resolves.toEqual([]);
    await expect(errorsOf({ arDishesLimit: 0 })).resolves.toEqual([]);
    await expect(errorsOf({ arDishesLimit: AR_DISHES_LIMIT_MAX })).resolves.toEqual([]);
  });

  it('rejects a negative, too large or fractional limit', async () => {
    expect(await errorsOf({ arDishesLimit: -1 })).not.toEqual([]);
    expect(await errorsOf({ arDishesLimit: AR_DISHES_LIMIT_MAX + 1 })).not.toEqual([]);
    expect(await errorsOf({ arDishesLimit: 2.5 })).not.toEqual([]);
  });

  it('rejects a non boolean switch', async () => {
    expect(await errorsOf({ arDishesActive: 'yes' })).not.toEqual([]);
  });

  it('refuses both fields from an owner (unknown fields are rejected)', async () => {
    const errors = await validate(
      plainToInstance(UpdateMyRestaurantInput, { arDishesActive: true, arDishesLimit: 99 }),
      validationOptions,
    );

    expect(errors.map((error) => error.property).sort()).toEqual(['arDishesActive', 'arDishesLimit']);
  });
});
