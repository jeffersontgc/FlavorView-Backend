import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, type FindOperator } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { Dish } from '../../dishes/entity/dishes.entity.js';
import { FileStorage } from '../../storage/file-storage.js';
import { UsersService } from '../../users/services/users.service.js';
import {
  RESTAURANT_MESSAGES,
  SLUG_SUFFIX_LENGTH,
  USER_MESSAGES,
} from '../../utils/constants.js';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import {
  Currency,
  RestaurantState,
  RestaurantStatus,
  WifiSecurity,
} from '../../utils/enums/restaurants.js';
import type { CreateRestaurantInput } from '../dto/create-restaurant.input.js';
import type { UpdateRestaurantInput } from '../dto/update-restaurant.input.js';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import { Restaurant } from '../restaurants.entity.js';
import { RestaurantService } from './restaurant.service.js';

const ownerInput = {
  firstName: 'Ana',
  lastName: 'Pérez',
  email: 'ana@example.com',
  password: 'Owner-Pass-2026',
};

// Plain object (not the DTO class type), so spreading it in the cases is safe.
const baseInput = {
  name: 'Café Ñandú',
  currency: Currency.NIO,
  supportedCurrencies: [Currency.NIO, Currency.USD],
  exchangeRate: 36.6243,
  owner: ownerInput,
} satisfies CreateRestaurantInput;

type SlugWhere = {
  uuid?: string;
  slug?: string;
  id?: number | FindOperator<number>;
};

// Excluded id of a `Not(id)` condition.
const excludedId = (id: SlugWhere['id']): number | undefined =>
  typeof id === 'object' ? (id.value as number) : undefined;

// In-memory stand-in of the restaurant and config tables: soft-deleted restaurants are hidden,
// as TypeORM does by default.
const buildRepository = () => {
  const rows: Restaurant[] = [];
  const configs: RestaurantConfig[] = [];
  const visible = () => rows.filter((row) => row.deletedAt === null);
  const insert = (restaurant: Restaurant, target: Restaurant[]) => {
    Object.assign(restaurant, {
      id: rows.length + target.length + 1,
      deletedAt: null,
      status: restaurant.status ?? RestaurantStatus.ACTIVE,
    });
    target.push(restaurant);
    return restaurant;
  };

  // Query runner of the transactions: its writes only reach the tables on commit
  // and are discarded on rollback, like a real transaction.
  const transaction = {
    pending: [] as Restaurant[],
    pendingConfigs: [] as RestaurantConfig[],
    pendingUpdates: [] as Array<() => void>,
    committed: false,
    rolledBack: false,
    released: false,
  };
  const manager = {
    create: vi.fn((entity: unknown, data: object) =>
      Object.assign(
        entity === RestaurantConfig ? new RestaurantConfig() : new Restaurant(),
        data,
      ),
    ),
    merge: vi.fn((_entity: unknown, target: object, ...sources: object[]) =>
      Object.assign(target, ...sources),
    ),
    save: vi.fn(async (entity: Restaurant | RestaurantConfig) => {
      if (entity instanceof RestaurantConfig) {
        if (!entity.id)
          transaction.pendingConfigs.push(
            Object.assign(entity, { id: configs.length + 1 }),
          );
        return entity;
      }
      return entity.id ? entity : insert(entity, transaction.pending);
    }),
    update: vi.fn(
      async (
        _entity: unknown,
        { id }: { id: number },
        data: Partial<Restaurant>,
      ) => {
        transaction.pendingUpdates.push(() =>
          Object.assign(rows.find((row) => row.id === id) ?? {}, data),
        );
      },
    ),
    softDelete: vi.fn(async (_entity: unknown, { id }: { id: number }) => {
      transaction.pendingUpdates.push(() =>
        Object.assign(rows.find((row) => row.id === id) ?? {}, {
          deletedAt: new Date(),
        }),
      );
    }),
  };
  const queryRunner = {
    manager,
    connect: vi.fn(async () => undefined),
    startTransaction: vi.fn(async () => undefined),
    commitTransaction: vi.fn(async () => {
      rows.push(...transaction.pending.splice(0));
      for (const config of transaction.pendingConfigs.splice(0)) {
        configs.push(config);
        const owner = rows.find((row) => row.id === config.restaurantId);
        if (owner) owner.config = config;
      }
      for (const apply of transaction.pendingUpdates.splice(0)) apply();
      transaction.committed = true;
    }),
    rollbackTransaction: vi.fn(async () => {
      transaction.pending.splice(0);
      transaction.pendingConfigs.splice(0);
      transaction.pendingUpdates.splice(0);
      transaction.rolledBack = true;
    }),
    release: vi.fn(async () => {
      transaction.released = true;
    }),
  };

  return {
    rows,
    configs,
    transaction,
    manager,
    dataSource: { createQueryRunner: () => queryRunner },
    repository: {
      findOne: vi.fn(
        async ({ where }: { where: SlugWhere }) =>
          visible().find((row) =>
            where.uuid === undefined
              ? row.id === where.id
              : row.uuid === where.uuid,
          ) ?? null,
      ),
      exists: vi.fn(async ({ where }: { where: SlugWhere }) =>
        visible().some(
          (row) => row.slug === where.slug && row.id !== excludedId(where.id),
        ),
      ),
    },
  };
};

describe('RestaurantService', () => {
  let service: RestaurantService;
  let store: ReturnType<typeof buildRepository>;
  const usersService = {
    createOwner: vi.fn(async () => ({ uuid: uuidv4() })),
    setOwnerActive: vi.fn(),
    softDeleteOwnerOfRestaurant: vi.fn(async () => undefined),
  };

  const dishRepository = { createQueryBuilder: vi.fn() };

  // Reads the config table of the in-memory store, as the real service reads restaurant_configs.
  const restaurantConfigsService = {
    findByRestaurantId: vi.fn(async (restaurantId: number) => {
      const config = store.configs.find(
        (row) => row.restaurantId === restaurantId,
      );
      if (!config) throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
      return config;
    }),
  };

  // Our own storage: plain http on localhost, as in development.
  const storage = {
    isPublicUrl: (url: string) =>
      url.startsWith('http://localhost:3000/files/'),
  };

  // Restaurant created through the service plus the owner the users mock answers with.
  const givenRestaurantWithOwner = async () => {
    await service.create(baseInput);
    const [restaurant] = store.rows;
    const owner = { uuid: uuidv4(), restaurantId: restaurant.id };
    usersService.setOwnerActive.mockImplementation(async () => owner);
    store.transaction.committed = false;
    return { restaurant, owner };
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    store = buildRepository();
    const moduleRef = await Test.createTestingModule({
      providers: [
        RestaurantService,
        { provide: getRepositoryToken(Restaurant), useValue: store.repository },
        { provide: getRepositoryToken(Dish), useValue: dishRepository },
        { provide: DataSource, useValue: store.dataSource },
        { provide: UsersService, useValue: usersService },
        {
          provide: RestaurantConfigsService,
          useValue: restaurantConfigsService,
        },
        { provide: FileStorage, useValue: storage },
      ],
    }).compile();
    service = moduleRef.get(RestaurantService);
  });

  describe('logo and cover URLs', () => {
    it('accepts an image stored by our own storage, even over http in development', async () => {
      const { uuid } = await service.create({
        ...baseInput,
        logoUrl: 'http://localhost:3000/files/restaurants/r/logo/a.webp',
        coverImageUrl: 'https://cdn.example.com/cover.jpg',
      });

      expect(store.rows[0]).toMatchObject({
        uuid,
        logoUrl: 'http://localhost:3000/files/restaurants/r/logo/a.webp',
      });
    });

    it('refuses a plain http URL from another host', async () => {
      await expect(
        service.create({
          ...baseInput,
          coverImageUrl: 'http://evil.example/cover.jpg',
        }),
      ).rejects.toThrow(
        new BadRequestException(RESTAURANT_MESSAGES.IMAGE_URL_NOT_ALLOWED),
      );
      const { restaurant } = await givenRestaurantWithOwner();
      await expect(
        service.update(restaurant.uuid, {
          logoUrl: 'http://evil.example/logo.png',
        }),
      ).rejects.toThrow(
        new BadRequestException(RESTAURANT_MESSAGES.IMAGE_URL_NOT_ALLOWED),
      );
    });
  });

  describe('create with its owner (transaction)', () => {
    it('creates the restaurant and its owner in the same transaction', async () => {
      const { uuid } = await service.create(baseInput);

      expect(store.rows).toHaveLength(1);
      expect(store.rows[0]).toMatchObject({ uuid });
      // The owner input is not copied into the restaurant row (the relation stays unset).
      expect(store.rows[0].owner).toBeUndefined();
      expect(usersService.createOwner).toHaveBeenCalledWith(
        ownerInput,
        store.rows[0],
        store.manager,
      );
      expect(store.transaction).toMatchObject({
        committed: true,
        rolledBack: false,
        released: true,
      });
    });

    it('saves the config of the restaurant in the same transaction, with the default template', async () => {
      const { uuid } = await service.create({
        ...baseInput,
        brandColor: '#B4441F',
      } as CreateRestaurantInput);

      expect(store.manager.create).toHaveBeenCalledWith(
        RestaurantConfig,
        expect.objectContaining({
          restaurantId: store.rows[0].id,
          currency: Currency.NIO,
          brandColor: '#B4441F',
        }),
      );
      expect(store.configs).toHaveLength(1);
      expect(store.configs[0]).toMatchObject({
        restaurantId: store.rows[0].id,
        brandColor: '#B4441F',
      });
      // The template is the column default ('clasica'): the service must not pick another one.
      expect(store.configs[0].menuTemplate ?? MenuTemplate.CLASICA).toBe(
        'clasica',
      );
      expect(store.rows[0].uuid).toBe(uuid);
      expect(store.transaction).toMatchObject({
        committed: true,
        rolledBack: false,
      });
    });

    it('keeps the config fields out of the restaurant row and the restaurant fields out of the config', async () => {
      await service.create({
        ...baseInput,
        city: 'Managua',
      } as CreateRestaurantInput);

      expect(store.rows[0]).toMatchObject({
        name: baseInput.name,
        city: 'Managua',
      });
      expect(store.rows[0]).not.toHaveProperty('currency');
      expect(store.rows[0]).not.toHaveProperty('exchangeRate');
      expect(store.configs[0]).not.toHaveProperty('name');
      expect(store.configs[0]).not.toHaveProperty('city');
    });

    it('rolls the restaurant and its config back when the owner cannot be created', async () => {
      usersService.createOwner.mockRejectedValueOnce(
        new ConflictException(USER_MESSAGES.EMAIL_TAKEN),
      );
      await expect(service.create(baseInput)).rejects.toThrow(
        ConflictException,
      );
      expect(store.rows).toHaveLength(0);
      expect(store.configs).toHaveLength(0);
    });

    it('rolls the restaurant back when the owner cannot be created', async () => {
      usersService.createOwner.mockRejectedValueOnce(
        new ConflictException(USER_MESSAGES.EMAIL_TAKEN),
      );

      await expect(service.create(baseInput)).rejects.toThrow(
        new ConflictException(USER_MESSAGES.EMAIL_TAKEN),
      );

      expect(store.rows).toHaveLength(0);
      expect(store.transaction).toMatchObject({
        committed: false,
        rolledBack: true,
        released: true,
      });
    });
  });

  describe('setOwnerActive (transaction)', () => {
    it('deactivating the owner makes its restaurant inactive', async () => {
      const { restaurant, owner } = await givenRestaurantWithOwner();

      await expect(service.setOwnerActive(owner.uuid, false)).resolves.toEqual({
        status: 'ok',
        uuid: owner.uuid,
      });

      expect(usersService.setOwnerActive).toHaveBeenCalledWith(
        owner.uuid,
        false,
        store.manager,
      );
      expect(restaurant.status).toBe(RestaurantStatus.INACTIVE);
      expect(store.transaction).toMatchObject({
        committed: true,
        released: true,
      });
    });

    it('reactivating the owner makes its restaurant active again', async () => {
      const { restaurant, owner } = await givenRestaurantWithOwner();
      await service.setOwnerActive(owner.uuid, false);

      await service.setOwnerActive(owner.uuid, true);

      expect(restaurant.status).toBe(RestaurantStatus.ACTIVE);
    });

    it('rolls back and leaves the restaurant untouched when the user cannot be changed', async () => {
      const { restaurant } = await givenRestaurantWithOwner();
      usersService.setOwnerActive.mockRejectedValueOnce(
        new BadRequestException(USER_MESSAGES.ONLY_OWNERS),
      );

      await expect(service.setOwnerActive(uuidv4(), false)).rejects.toThrow(
        new BadRequestException(USER_MESSAGES.ONLY_OWNERS),
      );

      expect(restaurant.status).not.toBe(RestaurantStatus.INACTIVE);
      expect(store.transaction).toMatchObject({
        committed: false,
        rolledBack: true,
        released: true,
      });
    });
  });

  describe('create', () => {
    it('creates the restaurant with a uuid and a slug from its name', async () => {
      const result = await service.create(baseInput);

      expect(result.status).toBe('ok');
      expect(isUuid(result.uuid)).toBe(true);
      expect(store.rows[0]).toMatchObject({
        uuid: result.uuid,
        slug: 'cafe-nandu',
      });
      expect(store.configs[0]).toMatchObject({
        restaurantId: store.rows[0].id,
        exchangeRate: 36.6243,
      });
    });

    it('makes a generated slug unique when it is taken', async () => {
      await service.create(baseInput);
      const { uuid } = await service.create(baseInput);

      expect(store.rows[1].slug).toBe(
        `cafe-nandu-${(uuid as string).slice(0, SLUG_SUFFIX_LENGTH)}`,
      );
    });

    it('refuses a slug chosen by hand that is taken', async () => {
      await service.create({ ...baseInput, slug: 'mi-restaurante' });

      await expect(
        service.create({ ...baseInput, slug: 'mi-restaurante' }),
      ).rejects.toThrow(new ConflictException(RESTAURANT_MESSAGES.SLUG_TAKEN));
    });

    it('frees the slug of a removed restaurant', async () => {
      const { uuid } = await service.create({
        ...baseInput,
        slug: 'mi-restaurante',
      });
      await service.remove(uuid as string);

      await expect(
        service.create({ ...baseInput, slug: 'mi-restaurante' }),
      ).resolves.toMatchObject({ status: 'ok' });
    });

    it('requires the main currency to be a supported one', async () => {
      await expect(
        service.create({
          ...baseInput,
          currency: Currency.USD,
          supportedCurrencies: [Currency.NIO],
        }),
      ).rejects.toThrow(
        new BadRequestException(RESTAURANT_MESSAGES.CURRENCY_NOT_SUPPORTED),
      );
      expect(store.rows).toHaveLength(0);
    });
  });

  describe('findPage', () => {
    // Records the builder calls and answers `[rows, total]` like getManyAndCount.
    const givenQueryBuilder = (total: number) => {
      const calls = {
        where: [] as unknown[][],
        andWhere: [] as unknown[][],
        orderBy: [] as unknown[][],
        addOrderBy: [] as unknown[][],
        leftJoinAndSelect: [] as unknown[][],
        skip: [] as unknown[][],
        take: [] as unknown[][],
      };
      const builder: Record<string, unknown> = {};
      for (const name of Object.keys(calls) as (keyof typeof calls)[]) {
        builder[name] = vi.fn((...args: unknown[]) => {
          calls[name].push(args);
          return builder;
        });
      }
      builder.getManyAndCount = vi.fn(async () => [[], total]);
      Object.assign(store.repository, {
        createQueryBuilder: vi.fn(() => builder),
      });
      return calls;
    };

    it('escapes LIKE wildcards in the search', async () => {
      const calls = givenQueryBuilder(0);

      await service.findPage({ search: '50%' }, new PaginationInput());

      expect(calls.andWhere).toContainEqual([
        "restaurant.name ILIKE :search ESCAPE '\\'",
        { search: '%50\\%%' },
      ]);
    });

    it('filters inactive by isActive or status', async () => {
      const calls = givenQueryBuilder(0);

      await service.findPage(
        { state: RestaurantState.INACTIVE },
        new PaginationInput(),
      );

      expect(calls.andWhere).toContainEqual([
        'NOT (config.isActive = true AND restaurant.status = :active)',
        { active: RestaurantStatus.ACTIVE },
      ]);
    });

    it('filters active by isActive and status', async () => {
      const calls = givenQueryBuilder(0);

      await service.findPage(
        { state: RestaurantState.ACTIVE },
        new PaginationInput(),
      );

      expect(calls.andWhere).toContainEqual([
        'config.isActive = true AND restaurant.status = :active',
        { active: RestaurantStatus.ACTIVE },
      ]);
    });

    it('adds no condition without filter, joins the owner and orders newest first', async () => {
      const calls = givenQueryBuilder(0);

      await service.findPage({}, new PaginationInput());

      expect(calls.andWhere).toHaveLength(0);
      expect(calls.leftJoinAndSelect).toEqual([
        ['restaurant.owner', 'owner'],
        ['restaurant.config', 'config'],
      ]);
      expect(calls.orderBy).toEqual([['restaurant.createdAt', 'DESC']]);
      expect(calls.addOrderBy).toEqual([['restaurant.id', 'DESC']]);
    });

    it('returns pageInfo', async () => {
      const calls = givenQueryBuilder(3);
      const pagination = Object.assign(new PaginationInput(), {
        page: 1,
        take: 2,
      });

      const result = await service.findPage({}, pagination);

      expect(calls.skip).toEqual([[0]]);
      expect(calls.take).toEqual([[2]]);
      expect(result.pageInfo).toEqual({
        total: 3,
        currentPage: 1,
        nextPage: 2,
        prevPage: null,
        lastPage: 2,
      });
    });
  });

  describe('findServingMenuRefs', () => {
    // Records every builder call; getRawMany answers the given rows.
    const givenRefsBuilder = (rows: unknown[]) => {
      const calls: Record<string, unknown[][]> = {};
      const builder: Record<string, unknown> = {};
      for (const name of [
        'select',
        'addSelect',
        'innerJoin',
        'leftJoin',
        'where',
        'groupBy',
        'orderBy',
        'limit',
      ]) {
        calls[name] = [];
        builder[name] = vi.fn((...args: unknown[]) => {
          calls[name].push(args);
          return builder;
        });
      }
      builder.getRawMany = vi.fn(async () => rows);
      Object.assign(store.repository, {
        createQueryBuilder: vi.fn(() => builder),
      });
      return calls;
    };

    it('lists only restaurants serving their menu, in one capped aggregate query', async () => {
      const rows = [
        {
          slug: 'la-casona',
          updatedAt: new Date('2026-10-03T10:00:00.000Z'),
          coverImageUrl: null,
        },
      ];
      const calls = givenRefsBuilder(rows);

      await expect(service.findServingMenuRefs(50)).resolves.toEqual(rows);

      expect(calls.where).toEqual([
        [
          'config.isActive = true AND restaurant.status = :active',
          { active: RestaurantStatus.ACTIVE },
        ],
      ]);
      expect(calls.limit).toEqual([[50]]);
      expect(calls.groupBy).toEqual([['restaurant.id']]);
      expect(calls.orderBy).toEqual([['restaurant.id', 'ASC']]);
    });

    it('dates each menu by its latest change among the restaurant, active categories and available dishes', async () => {
      const calls = givenRefsBuilder([]);

      await service.findServingMenuRefs(50);

      expect(calls.addSelect).toContainEqual([
        'GREATEST(restaurant.updatedAt, MAX(config.updatedAt), MAX(category.updatedAt), MAX(dish.updatedAt))',
        'updatedAt',
      ]);
      expect(calls.innerJoin).toEqual([['restaurant.config', 'config']]);
      expect(calls.leftJoin).toEqual([
        ['restaurant.categories', 'category', 'category.isActive = true'],
        ['category.dishes', 'dish', 'dish.isAvailable = true'],
      ]);
    });
  });

  describe('countByState', () => {
    // Records select/addSelect/setParameter calls; getRawOne answers the given row.
    const givenCountBuilder = (
      row: { active: string; total: string } | undefined,
    ) => {
      const calls = {
        select: [] as unknown[][],
        addSelect: [] as unknown[][],
        innerJoin: [] as unknown[][],
        setParameter: [] as unknown[][],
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

    it('turns the raw strings into numbers and derives inactive from the total', async () => {
      givenCountBuilder({ active: '3', total: '4' });

      await expect(service.countByState()).resolves.toEqual({
        active: 3,
        inactive: 1,
      });
    });

    it('answers zeros when there is no row', async () => {
      givenCountBuilder(undefined);

      await expect(service.countByState()).resolves.toEqual({
        active: 0,
        inactive: 0,
      });
    });

    it('counts as active only isActive = true with status active', async () => {
      const calls = givenCountBuilder({ active: '0', total: '0' });

      await service.countByState();

      expect(calls.select).toEqual([
        [
          'COUNT(*) FILTER (WHERE config.isActive = true AND restaurant.status = :active)',
          'active',
        ],
      ]);
      expect(calls.innerJoin).toEqual([['restaurant.config', 'config']]);
      expect(calls.addSelect).toEqual([['COUNT(*)', 'total']]);
      expect(calls.setParameter).toEqual([['active', RestaurantStatus.ACTIVE]]);
    });
  });

  describe('findLatest', () => {
    it('loads the newest restaurants with their owner, limited', async () => {
      const find = vi.fn(async () => []);
      Object.assign(store.repository, { find });

      await service.findLatest(5);

      expect(find).toHaveBeenCalledWith({
        relations: { owner: true, config: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        take: 5,
      });
    });
  });

  describe('findByUuid', () => {
    it('returns the restaurant', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(service.findByUuid(uuid as string)).resolves.toMatchObject({
        name: 'Café Ñandú',
      });
    });

    it('throws NotFound for an unknown or removed restaurant', async () => {
      const { uuid } = await service.create(baseInput);
      await service.remove(uuid as string);

      await expect(service.findByUuid(uuid as string)).rejects.toThrow(
        new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND),
      );
    });
  });

  describe('getArQuota', () => {
    // Records the query that counts the consumed slots; getCount answers `used`.
    const givenSlotCounter = (used: number) => {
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
      builder.getCount = vi.fn(async () => used);
      dishRepository.createQueryBuilder.mockReturnValue(builder);
      return calls;
    };

    const givenRestaurantWithAr = async (
      arDishesActive: boolean,
      arDishesLimit: number,
    ) => {
      await service.create(baseInput);
      Object.assign(store.configs[0], { arDishesActive, arDishesLimit });
      return { id: store.rows[0].id };
    };

    it('reports active, limit, used and remaining', async () => {
      const { id } = await givenRestaurantWithAr(true, 20);
      givenSlotCounter(12);

      await expect(service.getArQuota(id)).resolves.toEqual({
        active: true,
        limit: 20,
        used: 12,
        remaining: 8,
      });
    });

    it('counts only live dishes of the restaurant that consumed a slot', async () => {
      const { id } = await givenRestaurantWithAr(true, 5);
      const calls = givenSlotCounter(0);

      await service.getArQuota(id);

      expect(dishRepository.createQueryBuilder).toHaveBeenCalledWith('dish');
      expect(calls.innerJoin).toEqual([['dish.category', 'category']]);
      expect(calls.where).toEqual([
        ['category.restaurantId = :restaurantId', { restaurantId: id }],
      ]);
      // The query builder hides soft-deleted dishes by itself.
      expect(calls.andWhere).toEqual([['dish.arSlotConsumedAt IS NOT NULL']]);
    });

    it('never reports a negative remaining when root lowered the limit below the used', async () => {
      const { id } = await givenRestaurantWithAr(true, 3);
      givenSlotCounter(5);

      await expect(service.getArQuota(id)).resolves.toMatchObject({
        limit: 3,
        used: 5,
        remaining: 0,
      });
    });

    it('reports an inactive restaurant with its stored limit', async () => {
      const { id } = await givenRestaurantWithAr(false, 0);
      givenSlotCounter(0);

      await expect(service.getArQuota(id)).resolves.toEqual({
        active: false,
        limit: 0,
        used: 0,
        remaining: 0,
      });
    });

    it('throws NotFound for an unknown restaurant', async () => {
      await expect(service.getArQuota(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('lets root change the AR switch and limit, leaving the rest alone', async () => {
      const { uuid } = await service.create(baseInput);

      await service.update(uuid as string, {
        arDishesActive: true,
        arDishesLimit: 20,
      });

      expect(store.configs[0]).toMatchObject({
        arDishesActive: true,
        arDishesLimit: 20,
      });
      expect(store.rows[0].name).toBe(baseInput.name);
    });

    it('refuses null on the AR fields', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(
        service.update(
          uuid as string,
          { arDishesActive: null } as unknown as UpdateRestaurantInput,
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(
          uuid as string,
          { arDishesLimit: null } as unknown as UpdateRestaurantInput,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('changes only the fields sent and keeps the slug', async () => {
      const { uuid } = await service.create(baseInput);

      await service.update(uuid as string, {
        name: 'Nuevo Nombre',
        exchangeRate: 37,
      });

      expect(store.rows[0]).toMatchObject({
        name: 'Nuevo Nombre',
        slug: 'cafe-nandu',
      });
      expect(store.configs[0]).toMatchObject({
        exchangeRate: 37,
        currency: Currency.NIO,
      });
    });

    it('changes the slug only when sent, and refuses one in use', async () => {
      await service.create({ ...baseInput, slug: 'ocupado' });
      const { uuid } = await service.create(baseInput);

      await expect(
        service.update(uuid as string, { slug: 'ocupado' }),
      ).rejects.toThrow(ConflictException);
      await service.update(uuid as string, { slug: 'cafe-nandu' });
      await service.update(uuid as string, { slug: 'nuevo-slug' });
      expect(store.rows[1].slug).toBe('nuevo-slug');
    });

    it('checks the currency rule against the stored values', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(
        service.update(uuid as string, { supportedCurrencies: [Currency.USD] }),
      ).rejects.toThrow(
        new BadRequestException(RESTAURANT_MESSAGES.CURRENCY_NOT_SUPPORTED),
      );
    });

    it('refuses null on a required field', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(
        service.update(
          uuid as string,
          { name: null } as unknown as Partial<CreateRestaurantInput>,
        ),
      ).rejects.toThrow(new BadRequestException('name cannot be null'));
    });

    it('saves the guests Wi-Fi, keeps it when omitted, and clears all of it with the network name', async () => {
      const { uuid } = await service.create(baseInput);
      const wifi = {
        ssid: 'Clientes',
        password: '12345678',
        security: WifiSecurity.WEP,
        hidden: true,
      };

      await service.update(uuid as string, {
        wifi: { ...wifi, password: 'abcde' },
      });
      await service.update(uuid as string, { name: 'Otro nombre' });
      expect(store.configs[0]).toMatchObject({
        wifiSsid: 'Clientes',
        wifiPassword: 'abcde',
        wifiSecurity: WifiSecurity.WEP,
        wifiHidden: true,
      });

      await service.update(uuid as string, { wifi: { ...wifi, ssid: null } });
      expect(store.configs[0]).toMatchObject({
        wifiSsid: null,
        wifiPassword: null,
        wifiSecurity: WifiSecurity.WPA,
        wifiHidden: false,
      });
      expect(store.configs[0]).not.toHaveProperty('wifi');
    });

    it('throws NotFound for an unknown restaurant', async () => {
      await expect(
        service.update('00000000-0000-4000-8000-000000000000', { name: 'x' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('soft-deletes the restaurant', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(service.remove(uuid as string)).resolves.toEqual({
        status: 'ok',
        uuid,
      });
      expect(store.rows[0].deletedAt).toBeInstanceOf(Date);
    });

    it('removes the restaurant and its owner in one transaction', async () => {
      const { restaurant } = await givenRestaurantWithOwner();

      await expect(service.remove(restaurant.uuid)).resolves.toEqual({
        status: 'ok',
        uuid: restaurant.uuid,
      });

      expect(usersService.softDeleteOwnerOfRestaurant).toHaveBeenCalledWith(
        restaurant.id,
        store.manager,
      );
      expect(restaurant.deletedAt).toBeInstanceOf(Date);
      expect(store.transaction).toMatchObject({
        committed: true,
        rolledBack: false,
        released: true,
      });
    });

    it('rolls back when the owner cannot be removed', async () => {
      const { restaurant } = await givenRestaurantWithOwner();
      usersService.softDeleteOwnerOfRestaurant.mockRejectedValueOnce(
        new Error('owner delete failed'),
      );

      await expect(service.remove(restaurant.uuid)).rejects.toThrow(
        'owner delete failed',
      );

      expect(restaurant.deletedAt).toBeNull();
      expect(store.transaction).toMatchObject({
        committed: false,
        rolledBack: true,
        released: true,
      });
    });

    it('throws NotFound when it does not exist', async () => {
      await expect(
        service.remove('00000000-0000-4000-8000-000000000000'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
