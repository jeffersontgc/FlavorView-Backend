import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DishScanCleanup } from '../../dish-scans/dish-scan-cleanup.service.js';
import { DishScan } from '../../dish-scans/dish-scans.entity.js';
import { FileStorage } from '../../storage/file-storage.js';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, type FindOperator } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { Category } from '../../categories/categories.entity.js';
import { CategoriesService } from '../../categories/services/categories.service.js';
import {
  CATEGORY_MESSAGES,
  DISH_MESSAGES,
  SLUG_SUFFIX_LENGTH,
} from '../../utils/constants.js';
import type { UpdateDishInput } from '../dto/update-dish.input.js';
import { Dish } from '../entity/dishes.entity.js';
import { DishOptionsService } from './dish_options.service.js';
import { DishesService } from './dishes.service.js';

const RESTAURANT_ID = 10;

const buildCategory = (id: number, name: string): Category =>
  Object.assign(new Category(), {
    id,
    uuid: uuidv4(),
    restaurantId: RESTAURANT_ID,
    name,
  });

const MAIN_COURSES = buildCategory(1, 'Platos Fuertes');
const GRILL = buildCategory(2, 'Parrilla');

const dishInput = (extra: Record<string, unknown> = {}) => ({
  categoryUuid: MAIN_COURSES.uuid,
  name: 'Churrasco',
  price: 450,
  ...extra,
});

type DishWhere = {
  uuid?: string;
  slug?: string;
  categoryId?: number;
  id?: number | FindOperator<number>;
};

const excludedId = (id: DishWhere['id']): number | undefined =>
  typeof id === 'object' ? (id.value as number) : undefined;

// In-memory Repository<Dish> plus the transaction the service opens: writes in
// the transaction only reach `rows` on commit, like the real thing.
const buildStore = () => {
  const rows: Dish[] = [];
  const pending: Dish[] = [];
  const transaction = { committed: false, rolledBack: false, released: false };
  const visible = () => rows.filter((row) => row.deletedAt === null);
  const withCategory = (dish: Dish) =>
    Object.assign(dish, {
      category: [MAIN_COURSES, GRILL].find(
        (category) => category.id === dish.categoryId,
      ),
    });

  // Soft deletes inside the transaction, applied on commit.
  const pendingDeletes: number[] = [];
  const manager = {
    create: vi.fn((_entity: unknown, data: Partial<Dish>) =>
      Object.assign(new Dish(), data),
    ),
    save: vi.fn(async (dish: Dish) => {
      if (dish.id) return dish;
      Object.assign(dish, {
        id: rows.length + pending.length + 1,
        deletedAt: null,
      });
      pending.push(dish);
      return dish;
    }),
    softDelete: vi.fn(async (_entity: unknown, { id }: { id: number }) => {
      pendingDeletes.push(id);
    }),
    // The row-locked re-read of the optimistic concurrency check
    findOne: vi.fn(
      async (_entity: unknown, { where }: { where: { id: number } }) => {
        const row = visible().find((item) => item.id === where.id);
        return row ? { id: row.id, updatedAt: row.updatedAt } : null;
      },
    ),
    update: vi.fn(async () => ({ affected: 0 })),
    exists: vi.fn(async () => false),
  };
  const queryRunner = {
    manager,
    connect: vi.fn(async () => undefined),
    startTransaction: vi.fn(async () => undefined),
    commitTransaction: vi.fn(async () => {
      rows.push(...pending.splice(0));
      for (const id of pendingDeletes.splice(0)) {
        const row = rows.find((item) => item.id === id);
        if (row) row.deletedAt = new Date();
      }
      transaction.committed = true;
    }),
    rollbackTransaction: vi.fn(async () => {
      pending.splice(0);
      pendingDeletes.splice(0);
      transaction.rolledBack = true;
    }),
    release: vi.fn(async () => {
      transaction.released = true;
    }),
  };
  const repository = {
    exists: vi.fn(async ({ where }: { where: DishWhere }) =>
      visible().some(
        (row) =>
          row.categoryId === where.categoryId &&
          row.slug === where.slug &&
          row.id !== excludedId(where.id),
      ),
    ),
    maximum: vi.fn(async (_column: string, where: { categoryId: number }) => {
      const orders = rows
        .filter((row) => row.categoryId === where.categoryId)
        .map((row) => row.sortOrder);
      return orders.length ? Math.max(...orders) : null;
    }),
    findOne: vi.fn(async ({ where }: { where: DishWhere }) => {
      const dish = visible().find((row) => row.uuid === where.uuid);
      return dish ? withCategory(dish) : null;
    }),
    merge: vi.fn((target: Dish, ...sources: Partial<Dish>[]) =>
      Object.assign(target, ...sources),
    ),
    save: vi.fn(async (dish: Dish) => dish),
    softDelete: vi.fn(async ({ id }: { id: number }) => {
      const row = rows.find((item) => item.id === id);
      if (row) row.deletedAt = new Date();
    }),
    find: vi.fn(async () => rows),
  };
  return {
    rows,
    transaction,
    manager,
    repository,
    dataSource: { createQueryRunner: () => queryRunner },
  };
};

describe('DishesService', () => {
  let service: DishesService;
  let store: ReturnType<typeof buildStore>;
  const categoriesService = {
    findByUuid: vi.fn(async (restaurantId: number, uuid: string) => {
      const category = [MAIN_COURSES, GRILL].find((item) => item.uuid === uuid);
      if (!category || restaurantId !== RESTAURANT_ID)
        throw new NotFoundException(CATEGORY_MESSAGES.NOT_FOUND);
      return category;
    }),
  };
  const optionsService = { createForDish: vi.fn(async () => ({})) };
  const DISCARDED_SCAN_UUID = uuidv4();
  // Whether the transaction had committed when each cleanup step ran.
  const cleanupSteps: { step: string; committed: boolean }[] = [];
  const dishScanCleanup = {
    discardActiveScans: vi.fn(async () => {
      cleanupSteps.push({
        step: 'discard',
        committed: store.transaction.committed,
      });
      return [DISCARDED_SCAN_UUID];
    }),
    deleteFilesOf: vi.fn(async () => {
      cleanupSteps.push({
        step: 'deleteFiles',
        committed: store.transaction.committed,
      });
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    cleanupSteps.length = 0;
    store = buildStore();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishesService,
        { provide: getRepositoryToken(Dish), useValue: store.repository },
        { provide: DataSource, useValue: store.dataSource },
        { provide: CategoriesService, useValue: categoriesService },
        { provide: DishOptionsService, useValue: optionsService },
        {
          provide: FileStorage,
          useValue: {
            isPublicUrl: (url: string) =>
              url.startsWith('http://localhost:3000/files/'),
          },
        },
        { provide: DishScanCleanup, useValue: dishScanCleanup },
      ],
    }).compile();
    service = moduleRef.get(DishesService);
  });

  describe('create', () => {
    it('creates the dish in the chosen category with a uuid, slug and defaults', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      expect(isUuid(uuid)).toBe(true);
      expect(store.rows[0]).toMatchObject({
        uuid,
        categoryId: MAIN_COURSES.id,
        slug: 'churrasco',
        price: 450,
        description: null,
        modelGlbUrl: null,
        isAvailable: true,
        sortOrder: 0,
      });
      expect(store.transaction).toMatchObject({
        committed: true,
        released: true,
      });
    });

    it('creates the options in the same transaction, in the order sent', async () => {
      const options = [{ name: 'Término' }, { name: 'Extras' }];

      await service.create(RESTAURANT_ID, dishInput({ options }));

      const dishId = store.rows[0].id;
      expect(optionsService.createForDish).toHaveBeenNthCalledWith(
        1,
        dishId,
        options[0],
        store.manager,
        0,
      );
      expect(optionsService.createForDish).toHaveBeenNthCalledWith(
        2,
        dishId,
        options[1],
        store.manager,
        1,
      );
    });

    it('leaves no dish behind when an option is invalid', async () => {
      optionsService.createForDish.mockRejectedValueOnce(
        new BadRequestException('invalid option'),
      );

      await expect(
        service.create(
          RESTAURANT_ID,
          dishInput({ options: [{ name: 'Mal' }] }),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(store.rows).toHaveLength(0);
      expect(store.transaction).toMatchObject({
        committed: false,
        rolledBack: true,
        released: true,
      });
    });

    it('refuses a category of another restaurant before opening a transaction', async () => {
      await expect(
        service.create(RESTAURANT_ID + 1, dishInput()),
      ).rejects.toThrow(new NotFoundException(CATEGORY_MESSAGES.NOT_FOUND));
      expect(store.manager.save).not.toHaveBeenCalled();
    });

    it('keeps slugs unique per category', async () => {
      await service.create(RESTAURANT_ID, dishInput());
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      await service.create(
        RESTAURANT_ID,
        dishInput({ categoryUuid: GRILL.uuid }),
      );

      expect(store.rows[1].slug).toBe(
        `churrasco-${(uuid as string).slice(0, SLUG_SUFFIX_LENGTH)}`,
      );
      expect(store.rows[1].sortOrder).toBe(1);
      expect(store.rows[2].slug).toBe('churrasco');
    });

    it('refuses a slug chosen by hand already used in the category', async () => {
      await service.create(RESTAURANT_ID, dishInput({ slug: 'la-casa' }));

      await expect(
        service.create(RESTAURANT_ID, dishInput({ slug: 'la-casa' })),
      ).rejects.toThrow(new ConflictException(DISH_MESSAGES.SLUG_TAKEN));
    });
  });

  describe('update', () => {
    it('changes only the fields sent', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await service.update(RESTAURANT_ID, uuid as string, {
        price: 425.5,
        isAvailable: false,
      });

      expect(store.rows[0]).toMatchObject({
        price: 425.5,
        isAvailable: false,
        slug: 'churrasco',
        categoryId: 1,
      });
    });

    it('moves the dish to another category of the restaurant', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await service.update(RESTAURANT_ID, uuid as string, {
        categoryUuid: GRILL.uuid,
      });

      expect(store.rows[0]).toMatchObject({
        categoryId: GRILL.id,
        category: GRILL,
      });
    });

    it('refuses the move when the slug is taken in the target category', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      await service.create(
        RESTAURANT_ID,
        dishInput({ categoryUuid: GRILL.uuid }),
      );

      await expect(
        service.update(RESTAURANT_ID, uuid as string, {
          categoryUuid: GRILL.uuid,
        }),
      ).rejects.toThrow(new ConflictException(DISH_MESSAGES.SLUG_TAKEN));
      expect(store.rows[0].categoryId).toBe(MAIN_COURSES.id);
    });

    it('refuses null on a required field', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await expect(
        service.update(
          RESTAURANT_ID,
          uuid as string,
          { price: null } as unknown as UpdateDishInput,
        ),
      ).rejects.toThrow(new BadRequestException('price cannot be null'));
    });

    it('answers NotFound for an unknown dish', async () => {
      await expect(
        service.update(RESTAURANT_ID, uuidv4(), { price: 1 }),
      ).rejects.toThrow(new NotFoundException(DISH_MESSAGES.NOT_FOUND));
    });
  });

  describe('model URLs', () => {
    const STORED_GLB = 'http://localhost:3000/files/scans/abc/model.glb';

    it.each([
      [
        'https',
        {
          modelGlbUrl: 'https://cdn.example.com/a.glb',
          modelUsdzUrl: 'https://cdn.example.com/a.usdz',
        },
      ],
      [
        'a file of our storage (http in development)',
        { modelGlbUrl: STORED_GLB },
      ],
    ])('accepts %s', async (_case, models) => {
      await service.create(RESTAURANT_ID, dishInput(models));

      expect(store.rows[0]).toMatchObject(models);
    });

    it.each([
      ['another http host', 'http://evil.example.com/a.glb'],
      [
        'a lookalike of the storage base',
        'http://localhost:3000/files-evil/a.glb',
      ],
    ])(
      'refuses %s on create before writing anything',
      async (_case, modelUsdzUrl) => {
        await expect(
          service.create(RESTAURANT_ID, dishInput({ modelUsdzUrl })),
        ).rejects.toThrow(
          new BadRequestException(DISH_MESSAGES.MODEL_URL_NOT_ALLOWED),
        );
        expect(store.manager.save).not.toHaveBeenCalled();
      },
    );

    it('refuses a new foreign http URL on update and keeps the stored one', async () => {
      const { uuid } = await service.create(
        RESTAURANT_ID,
        dishInput({ modelGlbUrl: STORED_GLB }),
      );

      await expect(
        service.update(RESTAURANT_ID, uuid as string, {
          modelGlbUrl: 'http://evil.example.com/a.glb',
        }),
      ).rejects.toThrow(
        new BadRequestException(DISH_MESSAGES.MODEL_URL_NOT_ALLOWED),
      );
      expect(store.rows[0].modelGlbUrl).toBe(STORED_GLB);
    });

    it('does not re-check a URL that did not change (a legacy model survives other edits)', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      store.rows[0].modelGlbUrl = 'http://legacy.example.com/old.glb';

      await service.update(RESTAURANT_ID, uuid as string, {
        name: 'Churrasco 2',
        modelGlbUrl: 'http://legacy.example.com/old.glb',
      });

      expect(store.rows[0]).toMatchObject({
        name: 'Churrasco 2',
        modelGlbUrl: 'http://legacy.example.com/old.glb',
      });
    });
  });

  describe('photo gallery', () => {
    const photo = (name: string) => `https://cdn.example.com/${name}.jpg`;
    const [FRONT, SIDE, TOP, CUT, PLATED, EXTRA] = [
      'front',
      'side',
      'top',
      'cut',
      'plated',
      'extra',
    ].map(photo);

    const createWithPhotos = async (imageUrls: string[], imageUrl?: string) => {
      const { uuid } = await service.create(
        RESTAURANT_ID,
        dishInput({ imageUrls, imageUrl }),
      );
      return uuid as string;
    };

    it('stores the photos in order with the chosen main photo', async () => {
      await createWithPhotos([FRONT, SIDE, TOP], SIDE);

      expect(store.rows[0]).toMatchObject({
        imageUrls: [FRONT, SIDE, TOP],
        imageUrl: SIDE,
      });
    });

    it('makes the first photo main when the list comes without imageUrl', async () => {
      await createWithPhotos([FRONT, SIDE]);

      expect(store.rows[0]).toMatchObject({
        imageUrls: [FRONT, SIDE],
        imageUrl: FRONT,
      });
    });

    it('creates a dish without photos with an empty gallery and no main photo', async () => {
      await service.create(RESTAURANT_ID, dishInput());

      expect(store.rows[0]).toMatchObject({ imageUrls: [], imageUrl: null });
    });

    it('accepts exactly five photos and refuses a sixth before writing anything', async () => {
      await createWithPhotos([FRONT, SIDE, TOP, CUT, PLATED]);
      expect(store.rows[0].imageUrls).toHaveLength(5);

      await expect(
        createWithPhotos([FRONT, SIDE, TOP, CUT, PLATED, EXTRA]),
      ).rejects.toThrow(new BadRequestException(DISH_MESSAGES.TOO_MANY_PHOTOS));
      expect(store.rows).toHaveLength(1);
    });

    it('refuses a photo repeated in the list', async () => {
      await expect(createWithPhotos([FRONT, SIDE, FRONT])).rejects.toThrow(
        new BadRequestException(DISH_MESSAGES.DUPLICATE_PHOTOS),
      );
      expect(store.manager.save).not.toHaveBeenCalled();
    });

    it('refuses a main photo that is not in the list', async () => {
      await expect(createWithPhotos([FRONT, SIDE], TOP)).rejects.toThrow(
        new BadRequestException(DISH_MESSAGES.MAIN_PHOTO_NOT_IN_PHOTOS),
      );
      await expect(createWithPhotos([], TOP)).rejects.toThrow(
        new BadRequestException(DISH_MESSAGES.MAIN_PHOTO_NOT_IN_PHOTOS),
      );
    });

    it('accepts a photo of our storage and refuses a foreign http one', async () => {
      const stored = 'http://localhost:3000/files/dishes/a.jpg';
      await createWithPhotos([stored]);
      expect(store.rows[0].imageUrl).toBe(stored);

      await expect(
        createWithPhotos([FRONT, 'http://evil.example.com/a.jpg']),
      ).rejects.toThrow(
        new BadRequestException(DISH_MESSAGES.PHOTO_URL_NOT_ALLOWED),
      );
    });

    it('reorders the photos and changes the main one on update', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE, TOP], FRONT);

      await service.update(RESTAURANT_ID, uuid, {
        imageUrls: [TOP, FRONT, SIDE],
        imageUrl: SIDE,
      });

      expect(store.rows[0]).toMatchObject({
        imageUrls: [TOP, FRONT, SIDE],
        imageUrl: SIDE,
      });
    });

    it('keeps the main photo when a list without imageUrl still contains it', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE, TOP], SIDE);

      await service.update(RESTAURANT_ID, uuid, { imageUrls: [TOP, SIDE] });

      expect(store.rows[0]).toMatchObject({
        imageUrls: [TOP, SIDE],
        imageUrl: SIDE,
      });
    });

    it('makes the next photo main when the main one is removed', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE, TOP], SIDE);

      await service.update(RESTAURANT_ID, uuid, { imageUrls: [FRONT, TOP] });

      expect(store.rows[0]).toMatchObject({
        imageUrls: [FRONT, TOP],
        imageUrl: TOP,
      });
    });

    it('makes the previous photo main when the removed main was the last one', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE, TOP], TOP);

      await service.update(RESTAURANT_ID, uuid, { imageUrls: [FRONT, SIDE] });

      expect(store.rows[0].imageUrl).toBe(SIDE);
    });

    it('removes the main photo when imageUrl is cleared alone, and the next one becomes main', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE], FRONT);

      await service.update(RESTAURANT_ID, uuid, {
        imageUrl: null,
      } as unknown as UpdateDishInput);

      expect(store.rows[0]).toMatchObject({
        imageUrls: [SIDE],
        imageUrl: SIDE,
      });
    });

    it('clears the gallery with an empty list', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE]);

      await service.update(RESTAURANT_ID, uuid, { imageUrls: [] });

      expect(store.rows[0]).toMatchObject({ imageUrls: [], imageUrl: null });
    });

    it('leaves the gallery alone when neither field is sent', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE], SIDE);

      await service.update(RESTAURANT_ID, uuid, { name: 'Churrasco 2' });

      expect(store.rows[0]).toMatchObject({
        imageUrls: [FRONT, SIDE],
        imageUrl: SIDE,
      });
    });

    it('refuses null imageUrls (an empty list clears the gallery)', async () => {
      const uuid = await createWithPhotos([FRONT]);

      await expect(
        service.update(RESTAURANT_ID, uuid, {
          imageUrls: null,
        } as unknown as UpdateDishInput),
      ).rejects.toThrow(new BadRequestException('imageUrls cannot be null'));
    });

    it('reads a dish saved before the gallery (only image_url) as its one-photo gallery, like the backfill', async () => {
      const uuid = await createWithPhotos([]);
      Object.assign(store.rows[0], { imageUrl: FRONT, imageUrls: [] });

      await service.update(RESTAURANT_ID, uuid, { imageUrls: [FRONT, SIDE] });

      expect(store.rows[0]).toMatchObject({
        imageUrls: [FRONT, SIDE],
        imageUrl: FRONT,
      });
    });

    it('a legacy imageUrl alone replaces the main photo in its place', async () => {
      const uuid = await createWithPhotos([FRONT, SIDE], SIDE);

      await service.update(RESTAURANT_ID, uuid, { imageUrl: TOP });

      expect(store.rows[0]).toMatchObject({
        imageUrls: [FRONT, TOP],
        imageUrl: TOP,
      });
    });

    it('does not re-check a stored legacy photo URL that stays', async () => {
      const uuid = await createWithPhotos([]);
      const legacy = 'http://legacy.example.com/old.jpg';
      Object.assign(store.rows[0], { imageUrl: legacy, imageUrls: [legacy] });

      await service.update(RESTAURANT_ID, uuid, {
        imageUrls: [legacy, FRONT],
        imageUrl: FRONT,
      });

      expect(store.rows[0]).toMatchObject({
        imageUrls: [legacy, FRONT],
        imageUrl: FRONT,
      });
    });
  });

  describe('remove', () => {
    it('soft-deletes the dish', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await expect(
        service.remove(RESTAURANT_ID, uuid as string),
      ).resolves.toEqual({ status: 'ok', uuid });
      expect(store.rows[0].deletedAt).toBeInstanceOf(Date);
      await expect(
        service.findByUuid(RESTAURANT_ID, uuid as string),
      ).rejects.toThrow(NotFoundException);
    });

    it("discards the dish's active scans in the same transaction and deletes their files after the commit", async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      store.transaction.committed = false;

      await service.remove(RESTAURANT_ID, uuid as string);

      expect(dishScanCleanup.discardActiveScans).toHaveBeenCalledWith(
        store.manager,
        { dishId: store.rows[0].id },
      );
      expect(dishScanCleanup.deleteFilesOf).toHaveBeenCalledWith([
        DISCARDED_SCAN_UUID,
      ]);
      expect(cleanupSteps).toEqual([
        { step: 'discard', committed: false },
        { step: 'deleteFiles', committed: true },
      ]);
    });

    it('keeps the dish when discarding its scans fails (rollback, no file deleted)', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      dishScanCleanup.discardActiveScans.mockRejectedValueOnce(
        new Error('db down'),
      );

      await expect(
        service.remove(RESTAURANT_ID, uuid as string),
      ).rejects.toThrow('db down');

      expect(store.transaction.rolledBack).toBe(true);
      expect(store.rows[0].deletedAt).toBeNull();
      expect(dishScanCleanup.deleteFilesOf).not.toHaveBeenCalled();
    });
  });

  describe('applied model and optimistic concurrency', () => {
    const APPLIED_GLB = 'http://localhost:3000/files/scans/abc/model.glb';
    const APPLIED_USDZ = 'http://localhost:3000/files/scans/abc/model.usdz';
    const SAVED_AT = new Date('2026-10-31T10:00:00.000Z');

    const givenDishWithModel = async (): Promise<string> => {
      const { uuid } = await service.create(
        RESTAURANT_ID,
        dishInput({ modelGlbUrl: APPLIED_GLB, modelUsdzUrl: APPLIED_USDZ }),
      );
      store.rows[0].updatedAt = SAVED_AT;
      return uuid as string;
    };

    it('update without model fields keeps the applied model and the slot', async () => {
      const uuid = await givenDishWithModel();

      await service.update(RESTAURANT_ID, uuid, { price: 99 });

      expect(store.rows[0]).toMatchObject({
        price: 99,
        modelGlbUrl: APPLIED_GLB,
        modelUsdzUrl: APPLIED_USDZ,
      });
      // Neither the applied scan nor the slot was touched
      expect(store.manager.update).not.toHaveBeenCalledWith(
        DishScan,
        expect.anything(),
        expect.anything(),
      );
      expect(store.manager.update).not.toHaveBeenCalledWith(
        Dish,
        expect.anything(),
        { arSlotConsumedAt: null },
      );
    });

    it('refuses an edit started before the dish last changed, and changes nothing', async () => {
      const uuid = await givenDishWithModel();
      const staleVersion = new Date(SAVED_AT.getTime() - 1);

      await expect(
        service.update(RESTAURANT_ID, uuid, {
          price: 99,
          modelGlbUrl: null,
          expectedUpdatedAt: staleVersion,
        } as unknown as UpdateDishInput),
      ).rejects.toThrow(
        new ConflictException(DISH_MESSAGES.CHANGED_SINCE_READ),
      );
      expect(store.rows[0]).toMatchObject({
        price: 450,
        modelGlbUrl: APPLIED_GLB,
      });
    });

    it('refuses it too when the dish changed between the read and the row lock', async () => {
      const uuid = await givenDishWithModel();
      store.manager.findOne.mockResolvedValueOnce({
        id: store.rows[0].id,
        updatedAt: new Date(SAVED_AT.getTime() + 5),
      });

      await expect(
        service.update(RESTAURANT_ID, uuid, {
          price: 99,
          expectedUpdatedAt: SAVED_AT,
        }),
      ).rejects.toThrow(
        new ConflictException(DISH_MESSAGES.CHANGED_SINCE_READ),
      );
      expect(store.transaction.rolledBack).toBe(true);
    });

    it('saves an edit started from the current version', async () => {
      const uuid = await givenDishWithModel();

      await service.update(RESTAURANT_ID, uuid, {
        price: 99,
        expectedUpdatedAt: SAVED_AT,
      });

      expect(store.rows[0]).toMatchObject({
        price: 99,
        modelGlbUrl: APPLIED_GLB,
      });
    });
  });

  describe('counts', () => {
    // Records the builder calls; getRawOne and getCount answer the given values.
    const givenCountBuilder = (
      row: { total: string; available: string } | undefined,
      count = 0,
    ) => {
      const calls = {
        innerJoin: [] as unknown[][],
        select: [] as unknown[][],
        addSelect: [] as unknown[][],
        where: [] as unknown[][],
      };
      const builder: Record<string, unknown> = {};
      for (const name of Object.keys(calls) as (keyof typeof calls)[]) {
        builder[name] = vi.fn((...args: unknown[]) => {
          calls[name].push(args);
          return builder;
        });
      }
      builder.getRawOne = vi.fn(async () => row);
      builder.getCount = vi.fn(async () => count);
      Object.assign(store.repository, {
        createQueryBuilder: vi.fn(() => builder),
      });
      return calls;
    };

    it('countByRestaurant filters by the restaurant through the category and answers numbers', async () => {
      const calls = givenCountBuilder({ total: '9', available: '7' });

      await expect(service.countByRestaurant(RESTAURANT_ID)).resolves.toEqual({
        total: 9,
        available: 7,
      });
      expect(calls.innerJoin).toEqual([['dish.category', 'category']]);
      expect(calls.where).toEqual([
        [
          'category.restaurantId = :restaurantId',
          { restaurantId: RESTAURANT_ID },
        ],
      ]);
      expect(calls.addSelect).toEqual([
        ['COUNT(*) FILTER (WHERE dish.isAvailable = true)', 'available'],
      ]);
    });

    it('countByRestaurant answers zeros when there is no row', async () => {
      givenCountBuilder(undefined);

      await expect(service.countByRestaurant(RESTAURANT_ID)).resolves.toEqual({
        total: 0,
        available: 0,
      });
    });

    it('countAll joins category and restaurant (so deleted parents leave out their dishes) and returns the count', async () => {
      const calls = givenCountBuilder(undefined, 12);

      await expect(service.countAll()).resolves.toBe(12);
      expect(calls.innerJoin).toEqual([
        ['dish.category', 'category'],
        ['category.restaurant', 'restaurant'],
      ]);
    });
  });

  describe('findForMenu', () => {
    it('does not query when there are no categories', async () => {
      await expect(service.findForMenu([])).resolves.toEqual([]);
      expect(store.repository.find).not.toHaveBeenCalled();
    });

    it('asks only for the available dishes of those categories, in one query with their options', async () => {
      await service.findForMenu([1, 2]);

      expect(store.repository.find).toHaveBeenCalledTimes(1);
      const [query] = store.repository.find.mock.calls[0] as unknown as [
        {
          where: { categoryId: { value: number[] }; isAvailable: boolean };
          relations: unknown;
        },
      ];
      expect(query.where.isAvailable).toBe(true);
      expect(query.where.categoryId.value).toEqual([1, 2]);
      expect(query.relations).toEqual({ options: { items: true } });
    });
  });

  describe('findVisibleByUuid', () => {
    it('looks the dish up among the available dishes of the active categories of that restaurant', async () => {
      const calls = {
        innerJoin: [] as unknown[][],
        where: [] as unknown[][],
        andWhere: [] as unknown[][],
      };
      const builder: Record<string, unknown> = {};
      for (const name of Object.keys(calls) as (keyof typeof calls)[]) {
        builder[name] = vi.fn((...args: unknown[]) => {
          calls[name].push(args);
          return builder;
        });
      }
      builder.getOne = vi.fn(async () => null);
      Object.assign(store.repository, {
        createQueryBuilder: vi.fn(() => builder),
      });
      const dishUuid = uuidv4();

      await expect(
        service.findVisibleByUuid(RESTAURANT_ID, dishUuid),
      ).resolves.toBeNull();

      expect(calls.innerJoin).toEqual([['dish.category', 'category']]);
      expect(calls.where).toEqual([['dish.uuid = :uuid', { uuid: dishUuid }]]);
      expect(calls.andWhere).toEqual([
        [
          'category.restaurantId = :restaurantId',
          { restaurantId: RESTAURANT_ID },
        ],
        ['category.isActive = true'],
        ['dish.isAvailable = true'],
      ]);
    });
  });
});
