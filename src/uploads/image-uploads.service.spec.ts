import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import { v4 as uuidv4, validate as isUuid, version as uuidVersion } from 'uuid';
import { RestaurantService } from '../restaurants/services/restaurant.service.js';
import { FileStorage } from '../storage/file-storage.js';
import type { AuthUser } from '../types/auth.js';
import { IMAGE_UPLOAD, IMAGE_UPLOAD_MESSAGES } from '../utils/constants.js';
import { ImageUploadKind } from '../utils/enums/image-uploads.js';
import { Role } from '../utils/roles.js';
import {
  ImageUploadsService,
  type UploadedImageFile,
} from './image-uploads.service.js';

const PUBLIC_BASE_URL =
  'https://files.example.com/storage/v1/object/public/models';
const OWN_RESTAURANT_UUID = uuidv4();
const OTHER_RESTAURANT_UUID = uuidv4();
const STORED_KEY_PATTERN =
  /^restaurants\/([0-9a-f-]{36})\/(logo|cover|dish)\/([0-9a-f-]{36})\.webp$/;
const DARK_LUMA_MAX = 64;
const LIGHT_LUMA_MIN = 192;

const buildUser = (role: Role, restaurantUuid: string | null): AuthUser => ({
  id: 1,
  uuid: uuidv4(),
  email: `${role}@example.com`,
  role,
  restaurantId: restaurantUuid ? 7 : null,
  restaurantUuid,
  sessionId: 1,
  sessionUuid: uuidv4(),
});

const OWNER = buildUser(Role.OWNER, OWN_RESTAURANT_UUID);
const ROOT = buildUser(Role.ROOT, null);

// A large landscape photo as a phone takes it: JPEG with EXIF, GPS included.
const buildPhoto = async (width = 3000, height = 2000): Promise<Buffer> =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 180, g: 68, b: 31 },
    },
  })
    .jpeg()
    .withExif({
      IFD0: { Make: 'PhoneMaker', Model: 'Phone 12', Copyright: 'Owner' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '12/1 8/1 0/1',
        GPSLongitudeRef: 'W',
        GPSLongitude: '86/1 15/1 0/1',
      },
    })
    .toBuffer();

const buildPlainImage = (
  width: number,
  height: number,
  format: 'png' | 'webp',
): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: '#2f6b3a' } })
    .toFormat(format)
    .toBuffer();

const asJpegFile = (buffer: Buffer): UploadedImageFile => ({
  buffer,
  mimetype: 'image/jpeg',
  originalname: 'foto.jpg',
});

describe('ImageUploadsService', () => {
  let service: ImageUploadsService;
  let stored: Map<string, { body: Buffer; contentType: string }>;
  const restaurantService = {
    findByUuid: vi.fn(async (uuid: string) => {
      if (uuid !== OWN_RESTAURANT_UUID && uuid !== OTHER_RESTAURANT_UUID)
        throw new NotFoundException();
      return { uuid };
    }),
  };

  beforeEach(async () => {
    stored = new Map();
    const storage = {
      put: vi.fn(async (key: string, body: Buffer, contentType: string) => {
        stored.set(key, { body, contentType });
      }),
      getPublicUrl: (key: string) => `${PUBLIC_BASE_URL}/${key}`,
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        ImageUploadsService,
        { provide: FileStorage, useValue: storage },
        { provide: RestaurantService, useValue: restaurantService },
      ],
    }).compile();
    service = moduleRef.get(ImageUploadsService);
  });

  const readOnlyStored = () => {
    expect(stored.size).toBe(1);
    const [[key, file]] = [...stored.entries()];
    return { key, ...file };
  };

  describe('exact output size', () => {
    it.each([
      [ImageUploadKind.LOGO, 1024, 1024],
      [ImageUploadKind.COVER, 1920, 1080],
      [ImageUploadKind.DISH, 1600, 1200],
    ])(
      'stores a %s as a WebP of exactly %ix%i',
      async (kind, width, height) => {
        const result = await service.upload(
          OWNER,
          { kind },
          asJpegFile(await buildPhoto()),
        );

        const { body, contentType } = readOnlyStored();
        const metadata = await sharp(body).metadata();
        expect({
          format: metadata.format,
          width: metadata.width,
          height: metadata.height,
        }).toEqual({
          format: 'webp',
          width,
          height,
        });
        expect(contentType).toBe('image/webp');
        expect(result).toMatchObject({ width, height, kind });
      },
    );

    it('scales a small photo up to the exact size (there is no minimum)', async () => {
      await service.upload(
        OWNER,
        { kind: ImageUploadKind.COVER },
        asJpegFile(await buildPhoto(320, 240)),
      );

      const metadata = await sharp(readOnlyStored().body).metadata();
      expect([metadata.width, metadata.height]).toEqual([1920, 1080]);
    });

    it('keeps an image the admin already cropped to the exact size', async () => {
      const cropped = await buildPlainImage(1600, 1200, 'webp');

      await service.upload(
        OWNER,
        { kind: ImageUploadKind.DISH },
        { buffer: cropped, mimetype: 'image/webp', originalname: 'image.webp' },
      );

      const metadata = await sharp(readOnlyStored().body).metadata();
      expect([metadata.width, metadata.height]).toEqual([1600, 1200]);
    });
  });

  it('strips EXIF (GPS included) and the orientation tag', async () => {
    const photo = await buildPhoto();
    expect((await sharp(photo).metadata()).exif).toBeDefined();

    await service.upload(
      OWNER,
      { kind: ImageUploadKind.DISH },
      asJpegFile(photo),
    );

    const metadata = await sharp(readOnlyStored().body).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
  });

  it('turns a photo upright from its EXIF orientation before cropping', async () => {
    // Sideways pixels (black left half, white right half) tagged "rotate 90° clockwise to view"
    const sideways = await sharp({
      create: { width: 400, height: 200, channels: 3, background: '#ffffff' },
    })
      .composite([
        {
          input: {
            create: {
              width: 200,
              height: 200,
              channels: 3,
              background: '#000000',
            },
          },
          left: 0,
          top: 0,
        },
      ])
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    await service.upload(
      OWNER,
      { kind: ImageUploadKind.LOGO },
      asJpegFile(sideways),
    );

    // Upright, the black half is on top: the centered square shows black above and white below
    const { data, info } = await sharp(readOnlyStored().body)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const readLuma = (x: number, y: number) =>
      data[(y * info.width + x) * info.channels];
    expect(readLuma(512, 100)).toBeLessThan(DARK_LUMA_MAX);
    expect(readLuma(512, 924)).toBeGreaterThan(LIGHT_LUMA_MIN);
  });

  it('stores under restaurants/<restaurant>/<kind>/<uuid>.webp and returns its public URL', async () => {
    const result = await service.upload(
      OWNER,
      { kind: ImageUploadKind.DISH },
      asJpegFile(await buildPhoto()),
    );

    const { key } = readOnlyStored();
    const [, restaurantUuid, kind, fileUuid] =
      STORED_KEY_PATTERN.exec(key) ?? [];
    expect(restaurantUuid).toBe(OWN_RESTAURANT_UUID);
    expect(kind).toBe('dish');
    expect(isUuid(fileUuid) && uuidVersion(fileUuid)).toBe(4);
    expect(result.url).toBe(`${PUBLIC_BASE_URL}/${key}`);
  });

  it('gives every upload its own key (immutable URLs)', async () => {
    const photo = asJpegFile(await buildPhoto(800, 600));
    const first = await service.upload(
      OWNER,
      { kind: ImageUploadKind.LOGO },
      photo,
    );
    const second = await service.upload(
      OWNER,
      { kind: ImageUploadKind.LOGO },
      photo,
    );

    expect(first.url).not.toBe(second.url);
  });

  describe('file checks', () => {
    it('rejects a PNG renamed as .jpg (the bytes do not match the declared type)', async () => {
      const png = await buildPlainImage(64, 64, 'png');

      await expect(
        service.upload(OWNER, { kind: ImageUploadKind.LOGO }, asJpegFile(png)),
      ).rejects.toThrow(
        new UnsupportedMediaTypeException(
          IMAGE_UPLOAD_MESSAGES.FORMAT_MISMATCH,
        ),
      );
      expect(stored.size).toBe(0);
    });

    it('accepts a PNG declared as one', async () => {
      const png = await buildPlainImage(64, 64, 'png');

      await service.upload(
        OWNER,
        { kind: ImageUploadKind.LOGO },
        { buffer: png, mimetype: 'image/png', originalname: 'logo.png' },
      );

      expect(stored.size).toBe(1);
    });

    it('rejects a file that is not a JPEG, PNG or WebP', async () => {
      const gif = Buffer.from('GIF89a', 'latin1');

      await expect(
        service.upload(
          OWNER,
          { kind: ImageUploadKind.LOGO },
          { buffer: gif, mimetype: 'image/gif', originalname: 'a.gif' },
        ),
      ).rejects.toThrow(
        new UnsupportedMediaTypeException(
          IMAGE_UPLOAD_MESSAGES.UNSUPPORTED_FORMAT,
        ),
      );
    });

    it('rejects a file over the raw size limit before decoding it', async () => {
      const oversize = Buffer.alloc(IMAGE_UPLOAD.MAX_BYTES + 1);
      oversize.set([0xff, 0xd8, 0xff]);

      await expect(
        service.upload(
          OWNER,
          { kind: ImageUploadKind.COVER },
          asJpegFile(oversize),
        ),
      ).rejects.toThrow(
        new PayloadTooLargeException(IMAGE_UPLOAD_MESSAGES.TOO_LARGE),
      );
      expect(stored.size).toBe(0);
    });

    it('answers 422 for a corrupt image', async () => {
      const corrupt = Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        Buffer.alloc(512, 7),
      ]);

      await expect(
        service.upload(
          OWNER,
          { kind: ImageUploadKind.DISH },
          asJpegFile(corrupt),
        ),
      ).rejects.toThrow(
        new UnprocessableEntityException(IMAGE_UPLOAD_MESSAGES.UNREADABLE),
      );
    });
  });

  describe('restaurant scope', () => {
    it('stores an owner upload under their own restaurant', async () => {
      await service.upload(
        OWNER,
        { kind: ImageUploadKind.LOGO, restaurantUuid: OWN_RESTAURANT_UUID },
        asJpegFile(await buildPhoto(800, 800)),
      );

      expect(
        readOnlyStored().key.startsWith(
          `restaurants/${OWN_RESTAURANT_UUID}/logo/`,
        ),
      ).toBe(true);
    });

    it('forbids an owner from targeting another restaurant', async () => {
      await expect(
        service.upload(
          OWNER,
          { kind: ImageUploadKind.LOGO, restaurantUuid: OTHER_RESTAURANT_UUID },
          asJpegFile(await buildPhoto()),
        ),
      ).rejects.toThrow(
        new ForbiddenException(IMAGE_UPLOAD_MESSAGES.OTHER_RESTAURANT),
      );
      expect(stored.size).toBe(0);
    });

    it('forbids an owner account without a restaurant', async () => {
      await expect(
        service.upload(
          buildUser(Role.OWNER, null),
          { kind: ImageUploadKind.LOGO },
          asJpegFile(await buildPhoto()),
        ),
      ).rejects.toThrow(
        new ForbiddenException(IMAGE_UPLOAD_MESSAGES.NO_RESTAURANT),
      );
    });

    it('answers 400 to root without restaurantUuid', async () => {
      await expect(
        service.upload(
          ROOT,
          { kind: ImageUploadKind.COVER },
          asJpegFile(await buildPhoto()),
        ),
      ).rejects.toThrow(
        new BadRequestException(IMAGE_UPLOAD_MESSAGES.RESTAURANT_REQUIRED),
      );
    });

    it('lets root upload for the restaurant it names', async () => {
      await service.upload(
        ROOT,
        { kind: ImageUploadKind.COVER, restaurantUuid: OTHER_RESTAURANT_UUID },
        asJpegFile(await buildPhoto()),
      );

      expect(
        readOnlyStored().key.startsWith(
          `restaurants/${OTHER_RESTAURANT_UUID}/cover/`,
        ),
      ).toBe(true);
    });

    it('answers 404 to root naming an unknown restaurant', async () => {
      await expect(
        service.upload(
          ROOT,
          { kind: ImageUploadKind.COVER, restaurantUuid: uuidv4() },
          asJpegFile(await buildPhoto()),
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
