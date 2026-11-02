import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { DishScanCleanup } from '../../dish-scans/dish-scan-cleanup.service.js';
import type { FindOperator } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import {
  CATEGORY_MESSAGES,
  SLUG_SUFFIX_LENGTH,
} from '../../utils/constants.js';
import { Category } from '../categories.entity.js';
import type { UpdateCategoryInput } from '../dto/update-category.input.js';
import { CategoriesService } from './categories.service.js';

const OWN_RESTAURANT_ID = 10;
const OTHER_RESTAURANT_ID = 20;

type CategoryWhere = {
  uuid?: string;
  slug?: string;
  restaurantId?: number;
  id?: number | FindOperator<number>;
};

// Excluded id of a `Not(id)` condition.
const excludedId = (id: CategoryWhere['id']): number | undefined =>
  typeof id === 'object' ? (id.value as number) : undefined;

const matches = (
  row: Category,
  where: { restaurantId: number; isActive?: boolean },
) =>
  row.restaurantId === where.restaurantId &&
  (where.isActive === undefined || row.isActive === where.isActive);

const sortForMenu = (rows: Category[]) =>
  [...rows].sort(
    (a, b) =>
      a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || a.id - b.id,
  );

// In-memory stand-in of Repository<Category>: soft-deleted rows are hidden,
// as TypeORM does by default.
const buildRepository = () => {
  const rows: Category[] = [];
  const visible = () => rows.filter((row) => row.deletedAt === null);
  return {
    rows,
    repository: {
      create: vi.fn((data: Partial<Category>) =>
        Object.assign(new Category(), data),
      ),
      merge: vi.fn((target: Category, ...sources: Partial<Category>[]) =>
        Object.assign(target, ...sources),
      ),
      save: vi.fn(async (category: Category) => {
        if (!category.id) {
          Object.assign(category, { id: rows.length + 1, deletedAt: null });
          rows.push(category);
        }
        return category;
      }),
      findOne: vi.fn(
        async ({ where }: { where: CategoryWhere }) =>
          visible().find(
            (row) =>
              row.uuid === where.uuid &&
              row.restaurantId === where.restaurantId,
          ) ?? null,
      ),
      exists: vi.fn(async ({ where }: { where: CategoryWhere }) =>
        visible().some(
          (row) =>
            row.restaurantId === where.restaurantId &&
            row.slug === where.slug &&
            row.id !== excludedId(where.id),
        ),
      ),
      maximum: vi.fn(
        async (_column: 'sortOrder', where: { restaurantId: number }) => {
          const orders = rows
            .filter((row) => row.restaurantId === where.restaurantId)
            .map((row) => row.sortOrder);
          return orders.length ? Math.max(...orders) : null;
        },
      ),
      // Menu order (sortOrder, name, id) and the where/skip/take TypeORM applies.
      find: vi.fn(
        async ({
          where,
        }: {
          where: { restaurantId: number; isActive?: boolean };
        }) => sortForMenu(visible().filter((row) => matches(row, where))),
      ),
      findAndCount: vi.fn(
        async ({
          where,
          skip,
          take,
        }: {
          where: { restaurantId: number };
          skip: number;
          take: number;
        }) => {
          const all = sortForMenu(
            visible().filter((row) => matches(row, where)),
          );
          return [all.slice(skip, skip + take), all.length];
        },
      ),
      softDelete: vi.fn(async ({ id }: { id: number }) => {
        const row = rows.find((item) => item.id === id);
        if (row) row.deletedAt = new Date();
      }),
    },
  };
};

// The transaction remove() opens: the soft delete lands on commit, like the real thing.
const buildDataSource = (rows: Category[]) => {
  const pendingDeletes: number[] = [];
  const transaction = { committed: false, rolledBack: false };
  const manager = {
    softDelete: vi.fn(async (_entity: unknown, { id }: { id: number }) => {
      pendingDeletes.push(id);
    }),
  };
  const queryRunner = {
    manager,
    connect: vi.fn(async () => undefined),
    startTransaction: vi.fn(async () => undefined),
    commitTransaction: vi.fn(async () => {
      for (const id of pendingDeletes.splice(0)) {
        const row = rows.find((item) => item.id === id);
        if (row) row.deletedAt = new Date();
      }
      transaction.committed = true;
    }),
    rollbackTransaction: vi.fn(async () => {
      pendingDeletes.splice(0);
      transaction.rolledBack = true;
    }),
    release: vi.fn(async () => undefined),
  };
  return {
    manager,
    transaction,
    dataSource: { createQueryRunner: () => queryRunner },
  };
};

const DISCARDED_SCAN_UUIDS = [uuidv4(), uuidv4()];

describe('CategoriesService', () => {
  let service: CategoriesService;
  let store: ReturnType<typeof buildRepository>;
  let database: ReturnType<typeof buildDataSource>;
  // Whether the transaction had committed when each cleanup step ran.
  const cleanupSteps: { step: string; committed: boolean }[] = [];
  const dishScanCleanup = {
    discardActiveScans: vi.fn(async () => {
      cleanupSteps.push({
        step: 'discard',
        committed: database.transaction.committed,
      });
      return DISCARDED_SCAN_UUIDS;
    }),
    deleteFilesOf: vi.fn(async () => {
      cleanupSteps.push({
        step: 'deleteFiles',
        committed: database.transaction.committed,
      });
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    cleanupSteps.length = 0;
    store = buildRepository();
    database = buildDataSource(store.rows);
    const moduleRef = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: getRepositoryToken(Category), useValue: store.repository },
        { provide: getDataSourceToken(), useValue: database.dataSource },
        { provide: DishScanCleanup, useValue: dishScanCleanup },
      ],
    }).compile();
    service = moduleRef.get(CategoriesService);
  });

  const createIn = (
    restaurantId: number,
    name: string,
    extra: Partial<Category> = {},
  ) =>
    service.create(restaurantId, { name, ...extra } as Parameters<
      CategoriesService['create']
    >[1]);

  describe('create', () => {
    it('creates the category in the restaurant with a uuid, a slug and defaults', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Platos Fuertes');

      expect(isUuid(uuid)).toBe(true);
      expect(store.rows[0]).toMatchObject({
        uuid,
        restaurantId: OWN_RESTAURANT_ID,
        slug: 'platos-fuertes',
        description: null,
        icon: null,
        sortOrder: 0,
        isActive: true,
      });
    });

    it('saves the icon of the category when sent', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Bebidas', { icon: 'coffee' });

      expect(store.rows[0].icon).toBe('coffee');
    });

    it('places new categories after the last one of the same restaurant', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Entradas');
      await createIn(OWN_RESTAURANT_ID, 'Postres', { sortOrder: 5 });
      await createIn(OTHER_RESTAURANT_ID, 'Bebidas');
      await createIn(OWN_RESTAURANT_ID, 'Bebidas');

      expect(
        store.rows.map((row) => [row.restaurantId, row.sortOrder]),
      ).toEqual([
        [OWN_RESTAURANT_ID, 0],
        [OWN_RESTAURANT_ID, 5],
        [OTHER_RESTAURANT_ID, 0],
        [OWN_RESTAURANT_ID, 6],
      ]);
    });

    it('keeps slugs unique per restaurant only', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Entradas');
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');
      await createIn(OTHER_RESTAURANT_ID, 'Entradas');

      expect(store.rows[1].slug).toBe(
        `entradas-${(uuid as string).slice(0, SLUG_SUFFIX_LENGTH)}`,
      );
      expect(store.rows[2].slug).toBe('entradas');
    });

    it('refuses a slug chosen by hand that the restaurant already uses', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Entradas', { slug: 'para-picar' });

      await expect(
        createIn(OWN_RESTAURANT_ID, 'Otra', { slug: 'para-picar' }),
      ).rejects.toThrow(new ConflictException(CATEGORY_MESSAGES.SLUG_TAKEN));
    });
  });

  describe('update', () => {
    it('changes only the fields sent and keeps the slug', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await service.update(OWN_RESTAURANT_ID, uuid as string, {
        name: 'Para Picar',
        isActive: false,
      });

      expect(store.rows[0]).toMatchObject({
        name: 'Para Picar',
        isActive: false,
        slug: 'entradas',
        sortOrder: 0,
      });
    });

    it('sets the icon, keeps it when omitted, and removes it with null', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Bebidas');

      await service.update(OWN_RESTAURANT_ID, uuid as string, { icon: 'wine' });
      await service.update(OWN_RESTAURANT_ID, uuid as string, {
        name: 'Tragos',
      });
      expect(store.rows[0]).toMatchObject({ name: 'Tragos', icon: 'wine' });

      await service.update(OWN_RESTAURANT_ID, uuid as string, { icon: null });
      expect(store.rows[0].icon).toBeNull();
    });

    it('changes the slug only when sent, and refuses one in use', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Postres');
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await expect(
        service.update(OWN_RESTAURANT_ID, uuid as string, { slug: 'postres' }),
      ).rejects.toThrow(ConflictException);
      await service.update(OWN_RESTAURANT_ID, uuid as string, {
        slug: 'entradas',
      });
      await service.update(OWN_RESTAURANT_ID, uuid as string, {
        slug: 'para-picar',
      });
      expect(store.rows[1].slug).toBe('para-picar');
    });

    it('answers NotFound for a category of another restaurant', async () => {
      const { uuid } = await createIn(OTHER_RESTAURANT_ID, 'Ajena');

      await expect(
        service.update(OWN_RESTAURANT_ID, uuid as string, { name: 'Mía' }),
      ).rejects.toThrow(new NotFoundException(CATEGORY_MESSAGES.NOT_FOUND));
      expect(store.rows[0].name).toBe('Ajena');
    });

    it('refuses null on a required field', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await expect(
        service.update(
          OWN_RESTAURANT_ID,
          uuid as string,
          { name: null } as unknown as UpdateCategoryInput,
        ),
      ).rejects.toThrow(new BadRequestException('name cannot be null'));
    });
  });

  describe('findPage (owner panel)', () => {
    it('lists the restaurant categories in menu order, inactive ones too, paginated', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Postres', { sortOrder: 2 });
      await createIn(OWN_RESTAURANT_ID, 'Entradas', { sortOrder: 0 });
      await createIn(OWN_RESTAURANT_ID, 'Bebidas', {
        sortOrder: 1,
        isActive: false,
      });
      await createIn(OTHER_RESTAURANT_ID, 'Ajena');

      const firstPage = await service.findPage(OWN_RESTAURANT_ID, {
        page: 1,
        take: 2,
      });
      const secondPage = await service.findPage(OWN_RESTAURANT_ID, {
        page: 2,
        take: 2,
      });

      expect(firstPage.items.map((item) => item.name)).toEqual([
        'Entradas',
        'Bebidas',
      ]);
      expect(firstPage.pageInfo).toEqual({
        total: 3,
        currentPage: 1,
        nextPage: 2,
        prevPage: null,
        lastPage: 2,
      });
      expect(secondPage.items.map((item) => item.name)).toEqual(['Postres']);
      expect(secondPage.pageInfo).toMatchObject({
        nextPage: null,
        prevPage: 1,
      });
    });
  });

  describe('countByRestaurant', () => {
    const givenCountBuilder = (
      row: { total: string; active: string } | undefined,
    ) => {
      const calls = {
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
      Object.assign(store.repository, {
        createQueryBuilder: vi.fn(() => builder),
      });
      return calls;
    };

    it('filters by the restaurant and answers numbers', async () => {
      const calls = givenCountBuilder({ total: '4', active: '3' });

      await expect(
        service.countByRestaurant(OWN_RESTAURANT_ID),
      ).resolves.toEqual({ total: 4, active: 3 });
      expect(calls.where).toEqual([
        [
          'category.restaurantId = :restaurantId',
          { restaurantId: OWN_RESTAURANT_ID },
        ],
      ]);
      expect(calls.addSelect).toEqual([
        ['COUNT(*) FILTER (WHERE category.isActive = true)', 'active'],
      ]);
    });

    it('answers zeros when there is no row', async () => {
      givenCountBuilder(undefined);

      await expect(
        service.countByRestaurant(OWN_RESTAURANT_ID),
      ).resolves.toEqual({ total: 0, active: 0 });
    });
  });

  describe('findActiveByRestaurant (public menu)', () => {
    it('returns only the active categories of the restaurant, in menu order', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Postres', { sortOrder: 2 });
      await createIn(OWN_RESTAURANT_ID, 'Bebidas', {
        sortOrder: 1,
        isActive: false,
      });
      await createIn(OWN_RESTAURANT_ID, 'Entradas', { sortOrder: 0 });
      await createIn(OTHER_RESTAURANT_ID, 'Ajena');

      const categories =
        await service.findActiveByRestaurant(OWN_RESTAURANT_ID);

      expect(categories.map((category) => category.name)).toEqual([
        'Entradas',
        'Postres',
      ]);
    });
  });

  describe('findOverviewPage', () => {
    // Records the builder calls; getRawAndEntities answers the given entities and raw rows, getCount the total.
    const givenQueryBuilder = (
      entities: Partial<Category>[],
      raw: { dishes_count: string }[],
      total: number,
    ) => {
      const calls = {
        andWhere: [] as unknown[][],
        innerJoinAndSelect: [] as unknown[][],
        addSelect: [] as unknown[][],
        orderBy: [] as unknown[][],
        addOrderBy: [] as unknown[][],
        offset: [] as unknown[][],
        limit: [] as unknown[][],
      };
      const builder: Record<string, unknown> = {};
      for (const name of Object.keys(calls) as (keyof typeof calls)[]) {
        builder[name] = vi.fn((...args: unknown[]) => {
          calls[name].push(args);
          return builder;
        });
      }
      builder.getCount = vi.fn(async () => total);
      builder.getRawAndEntities = vi.fn(async () => ({ entities, raw }));
      Object.assign(store.repository, {
        createQueryBuilder: vi.fn(() => builder),
      });
      return calls;
    };

    it('pairs each category with its dish count as a number, by index', async () => {
      const first = Object.assign(new Category(), { id: 1, name: 'Entradas' });
      const second = Object.assign(new Category(), { id: 2, name: 'Postres' });
      givenQueryBuilder(
        [first, second],
        [{ dishes_count: '3' }, { dishes_count: '0' }],
        2,
      );

      const page = await service.findOverviewPage({}, new PaginationInput());

      expect(page.items).toEqual([
        { category: first, dishesCount: 3 },
        { category: second, dishesCount: 0 },
      ]);
      expect(page.pageInfo.total).toBe(2);
    });

    it('counts only live dishes of the category and orders by restaurant, menu order and id', async () => {
      const calls = givenQueryBuilder([], [], 0);

      await service.findOverviewPage(
        {},
        Object.assign(new PaginationInput(), { page: 2, take: 5 }),
      );

      expect(calls.innerJoinAndSelect).toContainEqual([
        'category.restaurant',
        'restaurant',
      ]);
      const [subquery, alias] = calls.addSelect[0] as [string, string];
      expect(alias).toBe('dishes_count');
      expect(subquery).toContain('COUNT(*)');
      expect(subquery).toContain('dishes.deleted_at IS NULL');
      expect(subquery).toContain('dishes.category_id = category.id');
      expect(calls.orderBy).toContainEqual(['restaurant.name', 'ASC']);
      expect(calls.addOrderBy).toEqual([
        ['category.sortOrder', 'ASC'],
        ['category.id', 'ASC'],
      ]);
      expect(calls.offset).toEqual([[5]]);
      expect(calls.limit).toEqual([[5]]);
    });

    it('filters by restaurant uuid only when given', async () => {
      const calls = givenQueryBuilder([], [], 0);
      await service.findOverviewPage({}, new PaginationInput());
      expect(calls.andWhere).toHaveLength(0);

      const restaurantUuid = uuidv4();
      await service.findOverviewPage({ restaurantUuid }, new PaginationInput());
      expect(calls.andWhere).toContainEqual([
        'restaurant.uuid = :restaurantUuid',
        { restaurantUuid },
      ]);
    });
  });

  describe('remove', () => {
    it('soft-deletes the category and frees its slug', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await expect(
        service.remove(OWN_RESTAURANT_ID, uuid as string),
      ).resolves.toEqual({ status: 'ok', uuid });
      expect(store.rows[0].deletedAt).toBeInstanceOf(Date);
      await createIn(OWN_RESTAURANT_ID, 'Entradas', { slug: 'entradas' });
    });

    it('discards the active scans of every dish of the category in the same transaction, files after the commit', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await service.remove(OWN_RESTAURANT_ID, uuid as string);

      expect(dishScanCleanup.discardActiveScans).toHaveBeenCalledWith(
        database.manager,
        { categoryId: store.rows[0].id },
      );
      expect(dishScanCleanup.deleteFilesOf).toHaveBeenCalledWith(
        DISCARDED_SCAN_UUIDS,
      );
      expect(cleanupSteps).toEqual([
        { step: 'discard', committed: false },
        { step: 'deleteFiles', committed: true },
      ]);
    });

    it('keeps the category when discarding the scans fails', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');
      dishScanCleanup.discardActiveScans.mockRejectedValueOnce(
        new Error('db down'),
      );

      await expect(
        service.remove(OWN_RESTAURANT_ID, uuid as string),
      ).rejects.toThrow('db down');

      expect(database.transaction.rolledBack).toBe(true);
      expect(store.rows[0].deletedAt).toBeNull();
      expect(dishScanCleanup.deleteFilesOf).not.toHaveBeenCalled();
    });

    it('answers NotFound for a category of another restaurant', async () => {
      const { uuid } = await createIn(OTHER_RESTAURANT_ID, 'Ajena');

      await expect(
        service.remove(OWN_RESTAURANT_ID, uuid as string),
      ).rejects.toThrow(NotFoundException);
      expect(store.rows[0].deletedAt).toBeNull();
      expect(dishScanCleanup.discardActiveScans).not.toHaveBeenCalled();
    });

    it('answers NotFound for an unknown category', async () => {
      await expect(service.remove(OWN_RESTAURANT_ID, uuidv4())).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
