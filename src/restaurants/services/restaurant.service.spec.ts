import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, type FindOperator } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { UsersService } from '../../users/services/users.service.js';
import {
  RESTAURANT_MESSAGES,
  SLUG_SUFFIX_LENGTH,
  USER_MESSAGES,
} from '../../utils/constants.js';
import { Currency, RestaurantStatus } from '../../utils/enums/restaurants.js';
import type { CreateRestaurantInput } from '../dto/create-restaurant.input.js';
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

type SlugWhere = { uuid?: string; slug?: string; id?: number | FindOperator<number> };

// Excluded id of a `Not(id)` condition.
const excludedId = (id: SlugWhere['id']): number | undefined =>
  typeof id === 'object' ? (id.value as number) : undefined;

// In-memory stand-in of Repository<Restaurant>: soft-deleted rows are hidden,
// as TypeORM does by default.
const buildRepository = () => {
  const rows: Restaurant[] = [];
  const visible = () => rows.filter((row) => row.deletedAt === null);
  const insert = (restaurant: Restaurant, target: Restaurant[]) => {
    Object.assign(restaurant, {
      id: rows.length + target.length + 1,
      deletedAt: null,
      isActive: restaurant.isActive ?? true,
    });
    target.push(restaurant);
    return restaurant;
  };

  // Query runner of the transactions: its writes only reach `rows` on commit
  // and are discarded on rollback, like a real transaction.
  const transaction = {
    pending: [] as Restaurant[],
    pendingUpdates: [] as Array<() => void>,
    committed: false,
    rolledBack: false,
    released: false,
  };
  const manager = {
    create: vi.fn((_entity: unknown, data: Partial<Restaurant>) => Object.assign(new Restaurant(), data)),
    save: vi.fn(async (restaurant: Restaurant) => insert(restaurant, transaction.pending)),
    update: vi.fn(async (_entity: unknown, { id }: { id: number }, data: Partial<Restaurant>) => {
      transaction.pendingUpdates.push(() => Object.assign(rows.find((row) => row.id === id) ?? {}, data));
    }),
  };
  const queryRunner = {
    manager,
    connect: vi.fn(async () => undefined),
    startTransaction: vi.fn(async () => undefined),
    commitTransaction: vi.fn(async () => {
      rows.push(...transaction.pending.splice(0));
      for (const apply of transaction.pendingUpdates.splice(0)) apply();
      transaction.committed = true;
    }),
    rollbackTransaction: vi.fn(async () => {
      transaction.pending.splice(0);
      transaction.pendingUpdates.splice(0);
      transaction.rolledBack = true;
    }),
    release: vi.fn(async () => {
      transaction.released = true;
    }),
  };

  return {
    rows,
    transaction,
    manager,
    dataSource: { createQueryRunner: () => queryRunner },
    repository: {
      create: vi.fn((data: Partial<Restaurant>) => Object.assign(new Restaurant(), data)),
      merge: vi.fn((target: Restaurant, ...sources: Partial<Restaurant>[]) => Object.assign(target, ...sources)),
      save: vi.fn(async (restaurant: Restaurant) => (restaurant.id ? restaurant : insert(restaurant, rows))),
      findOne: vi.fn(async ({ where }: { where: SlugWhere }) =>
        visible().find((row) => row.uuid === where.uuid) ?? null,
      ),
      exists: vi.fn(async ({ where }: { where: SlugWhere }) =>
        visible().some((row) => row.slug === where.slug && row.id !== excludedId(where.id)),
      ),
      softDelete: vi.fn(async ({ id }: { id: number }) => {
        const row = rows.find((item) => item.id === id);
        if (row) row.deletedAt = new Date();
      }),
    },
  };
};

describe('RestaurantService', () => {
  let service: RestaurantService;
  let store: ReturnType<typeof buildRepository>;
  const usersService = {
    createOwner: vi.fn(async () => ({ uuid: uuidv4() })),
    setOwnerActive: vi.fn(),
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
        { provide: DataSource, useValue: store.dataSource },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();
    service = moduleRef.get(RestaurantService);
  });

  describe('create with its owner (transaction)', () => {
    it('creates the restaurant and its owner in the same transaction', async () => {
      const { uuid } = await service.create(baseInput);

      expect(store.rows).toHaveLength(1);
      expect(store.rows[0]).toMatchObject({ uuid });
      // The owner input is not copied into the restaurant row (the relation stays unset).
      expect(store.rows[0].owner).toBeUndefined();
      expect(usersService.createOwner).toHaveBeenCalledWith(ownerInput, store.rows[0], store.manager);
      expect(store.transaction).toMatchObject({ committed: true, rolledBack: false, released: true });
    });

    it('rolls the restaurant back when the owner cannot be created', async () => {
      usersService.createOwner.mockRejectedValueOnce(new ConflictException(USER_MESSAGES.EMAIL_TAKEN));

      await expect(service.create(baseInput)).rejects.toThrow(
        new ConflictException(USER_MESSAGES.EMAIL_TAKEN),
      );

      expect(store.rows).toHaveLength(0);
      expect(store.transaction).toMatchObject({ committed: false, rolledBack: true, released: true });
    });
  });

  describe('setOwnerActive (transaction)', () => {
    it('deactivating the owner makes its restaurant inactive', async () => {
      const { restaurant, owner } = await givenRestaurantWithOwner();

      await expect(service.setOwnerActive(owner.uuid, false)).resolves.toEqual({
        status: 'ok',
        uuid: owner.uuid,
      });

      expect(usersService.setOwnerActive).toHaveBeenCalledWith(owner.uuid, false, store.manager);
      expect(restaurant.status).toBe(RestaurantStatus.INACTIVE);
      expect(store.transaction).toMatchObject({ committed: true, released: true });
    });

    it('reactivating the owner makes its restaurant active again', async () => {
      const { restaurant, owner } = await givenRestaurantWithOwner();
      await service.setOwnerActive(owner.uuid, false);

      await service.setOwnerActive(owner.uuid, true);

      expect(restaurant.status).toBe(RestaurantStatus.ACTIVE);
    });

    it('rolls back and leaves the restaurant untouched when the user cannot be changed', async () => {
      const { restaurant } = await givenRestaurantWithOwner();
      usersService.setOwnerActive.mockRejectedValueOnce(new BadRequestException(USER_MESSAGES.ONLY_OWNERS));

      await expect(service.setOwnerActive(uuidv4(), false)).rejects.toThrow(
        new BadRequestException(USER_MESSAGES.ONLY_OWNERS),
      );

      expect(restaurant.status).not.toBe(RestaurantStatus.INACTIVE);
      expect(store.transaction).toMatchObject({ committed: false, rolledBack: true, released: true });
    });
  });

  describe('create', () => {
    it('creates the restaurant with a uuid and a slug from its name', async () => {
      const result = await service.create(baseInput);

      expect(result.status).toBe('ok');
      expect(isUuid(result.uuid)).toBe(true);
      expect(store.rows[0]).toMatchObject({ uuid: result.uuid, slug: 'cafe-nandu', exchangeRate: 36.6243 });
    });

    it('makes a generated slug unique when it is taken', async () => {
      await service.create(baseInput);
      const { uuid } = await service.create(baseInput);

      expect(store.rows[1].slug).toBe(`cafe-nandu-${(uuid as string).slice(0, SLUG_SUFFIX_LENGTH)}`);
    });

    it('refuses a slug chosen by hand that is taken', async () => {
      await service.create({ ...baseInput, slug: 'mi-restaurante' });

      await expect(service.create({ ...baseInput, slug: 'mi-restaurante' })).rejects.toThrow(
        new ConflictException(RESTAURANT_MESSAGES.SLUG_TAKEN),
      );
    });

    it('frees the slug of a removed restaurant', async () => {
      const { uuid } = await service.create({ ...baseInput, slug: 'mi-restaurante' });
      await service.remove(uuid as string);

      await expect(service.create({ ...baseInput, slug: 'mi-restaurante' })).resolves.toMatchObject({ status: 'ok' });
    });

    it('requires the main currency to be a supported one', async () => {
      await expect(
        service.create({ ...baseInput, currency: Currency.USD, supportedCurrencies: [Currency.NIO] }),
      ).rejects.toThrow(new BadRequestException(RESTAURANT_MESSAGES.CURRENCY_NOT_SUPPORTED));
      expect(store.rows).toHaveLength(0);
    });
  });

  describe('findByUuid', () => {
    it('returns the restaurant', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(service.findByUuid(uuid as string)).resolves.toMatchObject({ name: 'Café Ñandú' });
    });

    it('throws NotFound for an unknown or removed restaurant', async () => {
      const { uuid } = await service.create(baseInput);
      await service.remove(uuid as string);

      await expect(service.findByUuid(uuid as string)).rejects.toThrow(
        new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND),
      );
    });
  });

  describe('update', () => {
    it('changes only the fields sent and keeps the slug', async () => {
      const { uuid } = await service.create(baseInput);

      await service.update(uuid as string, { name: 'Nuevo Nombre', exchangeRate: 37 });

      expect(store.rows[0]).toMatchObject({
        name: 'Nuevo Nombre',
        exchangeRate: 37,
        slug: 'cafe-nandu',
        currency: Currency.NIO,
      });
    });

    it('changes the slug only when sent, and refuses one in use', async () => {
      await service.create({ ...baseInput, slug: 'ocupado' });
      const { uuid } = await service.create(baseInput);

      await expect(service.update(uuid as string, { slug: 'ocupado' })).rejects.toThrow(ConflictException);
      await service.update(uuid as string, { slug: 'cafe-nandu' });
      await service.update(uuid as string, { slug: 'nuevo-slug' });
      expect(store.rows[1].slug).toBe('nuevo-slug');
    });

    it('checks the currency rule against the stored values', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(
        service.update(uuid as string, { supportedCurrencies: [Currency.USD] }),
      ).rejects.toThrow(new BadRequestException(RESTAURANT_MESSAGES.CURRENCY_NOT_SUPPORTED));
    });

    it('refuses null on a required field', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(
        service.update(uuid as string, { name: null } as unknown as Partial<CreateRestaurantInput>),
      ).rejects.toThrow(new BadRequestException('name cannot be null'));
    });

    it('throws NotFound for an unknown restaurant', async () => {
      await expect(service.update('00000000-0000-4000-8000-000000000000', { name: 'x' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('remove', () => {
    it('soft-deletes the restaurant', async () => {
      const { uuid } = await service.create(baseInput);

      await expect(service.remove(uuid as string)).resolves.toEqual({ status: 'ok', uuid });
      expect(store.rows[0].deletedAt).toBeInstanceOf(Date);
    });

    it('throws NotFound when it does not exist', async () => {
      await expect(service.remove('00000000-0000-4000-8000-000000000000')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
