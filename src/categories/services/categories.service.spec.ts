import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { FindOperator } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { CATEGORY_MESSAGES, SLUG_SUFFIX_LENGTH } from '../../utils/constants.js';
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

// In-memory stand-in of Repository<Category>: soft-deleted rows are hidden,
// as TypeORM does by default.
const buildRepository = () => {
  const rows: Category[] = [];
  const visible = () => rows.filter((row) => row.deletedAt === null);
  return {
    rows,
    repository: {
      create: vi.fn((data: Partial<Category>) => Object.assign(new Category(), data)),
      merge: vi.fn((target: Category, ...sources: Partial<Category>[]) => Object.assign(target, ...sources)),
      save: vi.fn(async (category: Category) => {
        if (!category.id) {
          Object.assign(category, { id: rows.length + 1, deletedAt: null });
          rows.push(category);
        }
        return category;
      }),
      findOne: vi.fn(async ({ where }: { where: CategoryWhere }) =>
        visible().find((row) => row.uuid === where.uuid && row.restaurantId === where.restaurantId) ?? null,
      ),
      exists: vi.fn(async ({ where }: { where: CategoryWhere }) =>
        visible().some(
          (row) =>
            row.restaurantId === where.restaurantId &&
            row.slug === where.slug &&
            row.id !== excludedId(where.id),
        ),
      ),
      maximum: vi.fn(async (_column: 'sortOrder', where: { restaurantId: number }) => {
        const orders = rows.filter((row) => row.restaurantId === where.restaurantId).map((row) => row.sortOrder);
        return orders.length ? Math.max(...orders) : null;
      }),
      softDelete: vi.fn(async ({ id }: { id: number }) => {
        const row = rows.find((item) => item.id === id);
        if (row) row.deletedAt = new Date();
      }),
    },
  };
};

describe('CategoriesService', () => {
  let service: CategoriesService;
  let store: ReturnType<typeof buildRepository>;

  beforeEach(async () => {
    store = buildRepository();
    const moduleRef = await Test.createTestingModule({
      providers: [CategoriesService, { provide: getRepositoryToken(Category), useValue: store.repository }],
    }).compile();
    service = moduleRef.get(CategoriesService);
  });

  const createIn = (restaurantId: number, name: string, extra: Partial<Category> = {}) =>
    service.create(restaurantId, { name, ...extra } as Parameters<CategoriesService['create']>[1]);

  describe('create', () => {
    it('creates the category in the restaurant with a uuid, a slug and defaults', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Platos Fuertes');

      expect(isUuid(uuid)).toBe(true);
      expect(store.rows[0]).toMatchObject({
        uuid,
        restaurantId: OWN_RESTAURANT_ID,
        slug: 'platos-fuertes',
        description: null,
        sortOrder: 0,
        isActive: true,
      });
    });

    it('places new categories after the last one of the same restaurant', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Entradas');
      await createIn(OWN_RESTAURANT_ID, 'Postres', { sortOrder: 5 });
      await createIn(OTHER_RESTAURANT_ID, 'Bebidas');
      await createIn(OWN_RESTAURANT_ID, 'Bebidas');

      expect(store.rows.map((row) => [row.restaurantId, row.sortOrder])).toEqual([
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

      expect(store.rows[1].slug).toBe(`entradas-${(uuid as string).slice(0, SLUG_SUFFIX_LENGTH)}`);
      expect(store.rows[2].slug).toBe('entradas');
    });

    it('refuses a slug chosen by hand that the restaurant already uses', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Entradas', { slug: 'para-picar' });

      await expect(createIn(OWN_RESTAURANT_ID, 'Otra', { slug: 'para-picar' })).rejects.toThrow(
        new ConflictException(CATEGORY_MESSAGES.SLUG_TAKEN),
      );
    });
  });

  describe('update', () => {
    it('changes only the fields sent and keeps the slug', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await service.update(OWN_RESTAURANT_ID, uuid as string, { name: 'Para Picar', isActive: false });

      expect(store.rows[0]).toMatchObject({ name: 'Para Picar', isActive: false, slug: 'entradas', sortOrder: 0 });
    });

    it('changes the slug only when sent, and refuses one in use', async () => {
      await createIn(OWN_RESTAURANT_ID, 'Postres');
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await expect(service.update(OWN_RESTAURANT_ID, uuid as string, { slug: 'postres' })).rejects.toThrow(
        ConflictException,
      );
      await service.update(OWN_RESTAURANT_ID, uuid as string, { slug: 'entradas' });
      await service.update(OWN_RESTAURANT_ID, uuid as string, { slug: 'para-picar' });
      expect(store.rows[1].slug).toBe('para-picar');
    });

    it('answers NotFound for a category of another restaurant', async () => {
      const { uuid } = await createIn(OTHER_RESTAURANT_ID, 'Ajena');

      await expect(service.update(OWN_RESTAURANT_ID, uuid as string, { name: 'Mía' })).rejects.toThrow(
        new NotFoundException(CATEGORY_MESSAGES.NOT_FOUND),
      );
      expect(store.rows[0].name).toBe('Ajena');
    });

    it('refuses null on a required field', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await expect(
        service.update(OWN_RESTAURANT_ID, uuid as string, { name: null } as unknown as UpdateCategoryInput),
      ).rejects.toThrow(new BadRequestException('name cannot be null'));
    });
  });

  describe('remove', () => {
    it('soft-deletes the category and frees its slug', async () => {
      const { uuid } = await createIn(OWN_RESTAURANT_ID, 'Entradas');

      await expect(service.remove(OWN_RESTAURANT_ID, uuid as string)).resolves.toEqual({ status: 'ok', uuid });
      expect(store.rows[0].deletedAt).toBeInstanceOf(Date);
      await createIn(OWN_RESTAURANT_ID, 'Entradas', { slug: 'entradas' });
    });

    it('answers NotFound for a category of another restaurant', async () => {
      const { uuid } = await createIn(OTHER_RESTAURANT_ID, 'Ajena');

      await expect(service.remove(OWN_RESTAURANT_ID, uuid as string)).rejects.toThrow(NotFoundException);
      expect(store.rows[0].deletedAt).toBeNull();
    });

    it('answers NotFound for an unknown category', async () => {
      await expect(service.remove(OWN_RESTAURANT_ID, uuidv4())).rejects.toThrow(NotFoundException);
    });
  });
});
