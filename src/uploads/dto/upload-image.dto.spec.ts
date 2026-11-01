import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { v4 as uuidv4 } from 'uuid';
import { UploadImageBody } from './upload-image.dto.js';

// Same options as the global ValidationPipe.
const readInvalidFields = async (
  body: Record<string, unknown>,
): Promise<string[]> => {
  const errors = await validate(plainToInstance(UploadImageBody, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((error) => error.property);
};

describe('UploadImageBody', () => {
  it.each(['logo', 'cover', 'dish'])('accepts the kind %s', async (kind) => {
    expect(await readInvalidFields({ kind })).toEqual([]);
  });

  it.each(['banner', 'dishPhoto', 'LOGO', ''])(
    'rejects the kind "%s"',
    async (kind) => {
      expect(await readInvalidFields({ kind })).toEqual(['kind']);
    },
  );

  it('rejects a missing kind', async () => {
    expect(await readInvalidFields({})).toEqual(['kind']);
  });

  it('accepts a v4 restaurantUuid and rejects anything else', async () => {
    expect(
      await readInvalidFields({ kind: 'cover', restaurantUuid: uuidv4() }),
    ).toEqual([]);
    expect(
      await readInvalidFields({ kind: 'cover', restaurantUuid: '42' }),
    ).toEqual(['restaurantUuid']);
  });

  it('rejects unknown fields', async () => {
    expect(
      await readInvalidFields({ kind: 'cover', path: '../../etc' }),
    ).toEqual(['path']);
  });
});
