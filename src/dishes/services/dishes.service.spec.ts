import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { FileStorage } from '../../storage/file-storage.js';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, type FindOperator } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { Category } from '../../categories/categories.entity.js';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { CATEGORY_MESSAGES, DISH_MESSAGES, SLUG_SUFFIX_LENGTH } from '../../utils/constants.js';
import type { UpdateDishInput } from '../dto/update-dish.input.js';
import { Dish } from '../entity/dishes.entity.js';
import { DishOptionsService } from './dish_options.service.js';
import { DishesService } from './dishes.service.js';

const RESTAURANT_ID = 10;

const buildCategory = (id: number, name: string): Category =>
  Object.assign(new Category(), { id, uuid: uuidv4(), restaurantId: RESTAURANT_ID, name });

const MAIN_COURSES = buildCategory(1, 'Platos Fuertes');
const GRILL = buildCategory(2, 'Parrilla');

const dishInput = (extra: Record<string, unknown> = {}) => ({
  categoryUuid: MAIN_COURSES.uuid,
  name: 'Churrasco',
  price: 450,
  ...extra,
});

type DishWhere = { uuid?: string; slug?: string; categoryId?: number; id?: number | FindOperator<number> };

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
    Object.assign(dish, { category: [MAIN_COURSES, GRILL].find((category) => category.id === dish.categoryId) });

  const manager = {
    create: vi.fn((_entity: unknown, data: Partial<Dish>) => Object.assign(new Dish(), data)),
    save: vi.fn(async (dish: Dish) => {
      Object.assign(dish, { id: rows.length + pending.length + 1, deletedAt: null });
      pending.push(dish);
      return dish;
    }),
  };
  const queryRunner = {
    manager,
    connect: vi.fn(async () => undefined),
    startTransaction: vi.fn(async () => undefined),
    commitTransaction: vi.fn(async () => {
      rows.push(...pending.splice(0));
      transaction.committed = true;
    }),
    rollbackTransaction: vi.fn(async () => {
      pending.splice(0);
      transaction.rolledBack = true;
    }),
    release: vi.fn(async () => {
      transaction.released = true;
    }),
  };
  const repository = {
    exists: vi.fn(async ({ where }: { where: DishWhere }) =>
      visible().some(
        (row) => row.categoryId === where.categoryId && row.slug === where.slug && row.id !== excludedId(where.id),
      ),
    ),
    maximum: vi.fn(async (_column: string, where: { categoryId: number }) => {
      const orders = rows.filter((row) => row.categoryId === where.categoryId).map((row) => row.sortOrder);
      return orders.length ? Math.max(...orders) : null;
    }),
    findOne: vi.fn(async ({ where }: { where: DishWhere }) => {
      const dish = visible().find((row) => row.uuid === where.uuid);
      return dish ? withCategory(dish) : null;
    }),
    merge: vi.fn((target: Dish, ...sources: Partial<Dish>[]) => Object.assign(target, ...sources)),
    save: vi.fn(async (dish: Dish) => dish),
    softDelete: vi.fn(async ({ id }: { id: number }) => {
      const row = rows.find((item) => item.id === id);
      if (row) row.deletedAt = new Date();
    }),
    find: vi.fn(async () => rows),
  };
  return { rows, transaction, manager, repository, dataSource: { createQueryRunner: () => queryRunner } };
};

describe('DishesService', () => {
  let service: DishesService;
  let store: ReturnType<typeof buildStore>;
  const categoriesService = {
    findByUuid: vi.fn(async (restaurantId: number, uuid: string) => {
      const category = [MAIN_COURSES, GRILL].find((item) => item.uuid === uuid);
      if (!category || restaurantId !== RESTAURANT_ID) throw new NotFoundException(CATEGORY_MESSAGES.NOT_FOUND);
      return category;
    }),
  };
  const optionsService = { createForDish: vi.fn(async () => ({})) };

  beforeEach(async () => {
    vi.clearAllMocks();
    store = buildStore();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishesService,
        { provide: getRepositoryToken(Dish), useValue: store.repository },
        { provide: DataSource, useValue: store.dataSource },
        { provide: CategoriesService, useValue: categoriesService },
        { provide: DishOptionsService, useValue: optionsService },
        { provide: FileStorage, useValue: { isPublicUrl: (url: string) => url.startsWith('http://localhost:3000/files/') } },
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
      expect(store.transaction).toMatchObject({ committed: true, released: true });
    });

    it('creates the options in the same transaction, in the order sent', async () => {
      const options = [{ name: 'Término' }, { name: 'Extras' }];

      await service.create(RESTAURANT_ID, dishInput({ options }));

      const dishId = store.rows[0].id;
      expect(optionsService.createForDish).toHaveBeenNthCalledWith(1, dishId, options[0], store.manager, 0);
      expect(optionsService.createForDish).toHaveBeenNthCalledWith(2, dishId, options[1], store.manager, 1);
    });

    it('leaves no dish behind when an option is invalid', async () => {
      optionsService.createForDish.mockRejectedValueOnce(new BadRequestException('invalid option'));

      await expect(service.create(RESTAURANT_ID, dishInput({ options: [{ name: 'Mal' }] }))).rejects.toThrow(
        BadRequestException,
      );
      expect(store.rows).toHaveLength(0);
      expect(store.transaction).toMatchObject({ committed: false, rolledBack: true, released: true });
    });

    it('refuses a category of another restaurant before opening a transaction', async () => {
      await expect(service.create(RESTAURANT_ID + 1, dishInput())).rejects.toThrow(
        new NotFoundException(CATEGORY_MESSAGES.NOT_FOUND),
      );
      expect(store.manager.save).not.toHaveBeenCalled();
    });

    it('keeps slugs unique per category', async () => {
      await service.create(RESTAURANT_ID, dishInput());
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      await service.create(RESTAURANT_ID, dishInput({ categoryUuid: GRILL.uuid }));

      expect(store.rows[1].slug).toBe(`churrasco-${(uuid as string).slice(0, SLUG_SUFFIX_LENGTH)}`);
      expect(store.rows[1].sortOrder).toBe(1);
      expect(store.rows[2].slug).toBe('churrasco');
    });

    it('refuses a slug chosen by hand already used in the category', async () => {
      await service.create(RESTAURANT_ID, dishInput({ slug: 'la-casa' }));

      await expect(service.create(RESTAURANT_ID, dishInput({ slug: 'la-casa' }))).rejects.toThrow(
        new ConflictException(DISH_MESSAGES.SLUG_TAKEN),
      );
    });
  });

  describe('update', () => {
    it('changes only the fields sent', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await service.update(RESTAURANT_ID, uuid as string, { price: 425.5, isAvailable: false });

      expect(store.rows[0]).toMatchObject({ price: 425.5, isAvailable: false, slug: 'churrasco', categoryId: 1 });
    });

    it('moves the dish to another category of the restaurant', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await service.update(RESTAURANT_ID, uuid as string, { categoryUuid: GRILL.uuid });

      expect(store.rows[0]).toMatchObject({ categoryId: GRILL.id, category: GRILL });
    });

    it('refuses the move when the slug is taken in the target category', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      await service.create(RESTAURANT_ID, dishInput({ categoryUuid: GRILL.uuid }));

      await expect(service.update(RESTAURANT_ID, uuid as string, { categoryUuid: GRILL.uuid })).rejects.toThrow(
        new ConflictException(DISH_MESSAGES.SLUG_TAKEN),
      );
      expect(store.rows[0].categoryId).toBe(MAIN_COURSES.id);
    });

    it('refuses null on a required field', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await expect(
        service.update(RESTAURANT_ID, uuid as string, { price: null } as unknown as UpdateDishInput),
      ).rejects.toThrow(new BadRequestException('price cannot be null'));
    });

    it('answers NotFound for an unknown dish', async () => {
      await expect(service.update(RESTAURANT_ID, uuidv4(), { price: 1 })).rejects.toThrow(
        new NotFoundException(DISH_MESSAGES.NOT_FOUND),
      );
    });
  });

  describe('model URLs', () => {
    const STORED_GLB = 'http://localhost:3000/files/scans/abc/model.glb';

    it.each([
      ['https', { modelGlbUrl: 'https://cdn.example.com/a.glb', modelUsdzUrl: 'https://cdn.example.com/a.usdz' }],
      ['a file of our storage (http in development)', { modelGlbUrl: STORED_GLB }],
    ])('accepts %s', async (_case, models) => {
      await service.create(RESTAURANT_ID, dishInput(models));

      expect(store.rows[0]).toMatchObject(models);
    });

    it.each([
      ['another http host', 'http://evil.example.com/a.glb'],
      ['a lookalike of the storage base', 'http://localhost:3000/files-evil/a.glb'],
    ])('refuses %s on create before writing anything', async (_case, modelUsdzUrl) => {
      await expect(service.create(RESTAURANT_ID, dishInput({ modelUsdzUrl }))).rejects.toThrow(
        new BadRequestException(DISH_MESSAGES.MODEL_URL_NOT_ALLOWED),
      );
      expect(store.manager.save).not.toHaveBeenCalled();
    });

    it('refuses a new foreign http URL on update and keeps the stored one', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput({ modelGlbUrl: STORED_GLB }));

      await expect(
        service.update(RESTAURANT_ID, uuid as string, { modelGlbUrl: 'http://evil.example.com/a.glb' }),
      ).rejects.toThrow(new BadRequestException(DISH_MESSAGES.MODEL_URL_NOT_ALLOWED));
      expect(store.rows[0].modelGlbUrl).toBe(STORED_GLB);
    });

    it('does not re-check a URL that did not change (a legacy model survives other edits)', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());
      store.rows[0].modelGlbUrl = 'http://legacy.example.com/old.glb';

      await service.update(RESTAURANT_ID, uuid as string, { name: 'Churrasco 2', modelGlbUrl: 'http://legacy.example.com/old.glb' });

      expect(store.rows[0]).toMatchObject({ name: 'Churrasco 2', modelGlbUrl: 'http://legacy.example.com/old.glb' });
    });
  });

  describe('remove', () => {
    it('soft-deletes the dish', async () => {
      const { uuid } = await service.create(RESTAURANT_ID, dishInput());

      await expect(service.remove(RESTAURANT_ID, uuid as string)).resolves.toEqual({ status: 'ok', uuid });
      expect(store.rows[0].deletedAt).toBeInstanceOf(Date);
      await expect(service.findByUuid(RESTAURANT_ID, uuid as string)).rejects.toThrow(NotFoundException);
    });
  });

  describe('counts', () => {
    // Records the builder calls; getRawOne and getCount answer the given values.
    const givenCountBuilder = (row: { total: string; available: string } | undefined, count = 0) => {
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
      Object.assign(store.repository, { createQueryBuilder: vi.fn(() => builder) });
      return calls;
    };

    it('countByRestaurant filters by the restaurant through the category and answers numbers', async () => {
      const calls = givenCountBuilder({ total: '9', available: '7' });

      await expect(service.countByRestaurant(RESTAURANT_ID)).resolves.toEqual({ total: 9, available: 7 });
      expect(calls.innerJoin).toEqual([['dish.category', 'category']]);
      expect(calls.where).toEqual([['category.restaurantId = :restaurantId', { restaurantId: RESTAURANT_ID }]]);
      expect(calls.addSelect).toEqual([['COUNT(*) FILTER (WHERE dish.isAvailable = true)', 'available']]);
    });

    it('countByRestaurant answers zeros when there is no row', async () => {
      givenCountBuilder(undefined);

      await expect(service.countByRestaurant(RESTAURANT_ID)).resolves.toEqual({ total: 0, available: 0 });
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
  });
});
