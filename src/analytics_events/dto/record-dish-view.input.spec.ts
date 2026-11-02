import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { v4 as uuidv4 } from 'uuid';
import { RecordDishViewInput } from './record-dish-view.input.js';

const validationOptions = {
  whitelist: true,
  forbidNonWhitelisted: true,
} as const;

const errorsOf = (payload: object) =>
  validate(
    plainToInstance(RecordDishViewInput, {
      slug: 'cafe-nandu',
      dishUuid: uuidv4(),
      sessionId: uuidv4(),
      ...payload,
    }),
    validationOptions,
  );

describe('RecordDishViewInput', () => {
  it('accepts a valid view, with or without platform', async () => {
    await expect(errorsOf({})).resolves.toEqual([]);
    await expect(errorsOf({ platform: 'ios' })).resolves.toEqual([]);
  });

  it('rejects ids that are not uuids', async () => {
    expect(
      (await errorsOf({ dishUuid: 'abc' })).map((error) => error.property),
    ).toEqual(['dishUuid']);
    expect(
      (await errorsOf({ sessionId: '1' })).map((error) => error.property),
    ).toEqual(['sessionId']);
  });

  it('rejects a slug that cannot be one', async () => {
    expect(
      (await errorsOf({ slug: "x' OR 1=1 --" })).map((error) => error.property),
    ).toEqual(['slug']);
  });

  it('rejects an unknown platform and unknown fields', async () => {
    expect(
      (await errorsOf({ platform: 'windows' })).map((error) => error.property),
    ).toEqual(['platform']);
    expect(await errorsOf({ restaurantId: 1 })).not.toEqual([]);
  });
});
