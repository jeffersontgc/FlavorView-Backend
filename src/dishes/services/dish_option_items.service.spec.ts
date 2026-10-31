import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { EntityManager } from 'typeorm';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { DISH_OPTION_ITEM_MESSAGES } from '../../utils/constants.js';
import type { UpdateDishOptionItemInput } from '../dto/update-dish-option-item.input.js';
import { DishOptionItem } from '../entity/dish_option_items.entity.js';
import { DishOptionItemsService } from './dish_option_items.service.js';

const RESTAURANT_ID = 10;
const OPTION_ID = 3;

const buildStore = () => {
  const rows: DishOptionItem[] = [];
  const repository = {
    create: vi.fn((data: Partial<DishOptionItem>) => Object.assign(new DishOptionItem(), data)),
    save: vi.fn(async (item: DishOptionItem) => {
      if (!item.id) {
        item.id = rows.length + 1;
        rows.push(item);
      }
      return item;
    }),
    maximum: vi.fn(async (_column: string, where: { dishOptionId: number }) => {
      const orders = rows.filter((row) => row.dishOptionId === where.dishOptionId).map((row) => row.sortOrder);
      return orders.length ? Math.max(...orders) : null;
    }),
    findOne: vi.fn(async ({ where }: { where: { uuid: string } }) => rows.find((row) => row.uuid === where.uuid) ?? null),
    merge: vi.fn((target: DishOptionItem, ...sources: Partial<DishOptionItem>[]) => Object.assign(target, ...sources)),
    delete: vi.fn(async ({ id }: { id: number }) => {
      rows.splice(rows.findIndex((row) => row.id === id), 1);
    }),
  };
  const manager = { getRepository: () => repository } as unknown as EntityManager;
  return { rows, repository: { ...repository, manager } };
};

describe('DishOptionItemsService', () => {
  let service: DishOptionItemsService;
  let store: ReturnType<typeof buildStore>;

  beforeEach(async () => {
    store = buildStore();
    const moduleRef = await Test.createTestingModule({
      providers: [DishOptionItemsService, { provide: getRepositoryToken(DishOptionItem), useValue: store.repository }],
    }).compile();
    service = moduleRef.get(DishOptionItemsService);
  });

  it('creates items with no extra cost by default, after the last one', async () => {
    await service.create(OPTION_ID, { name: 'Queso', additionalPrice: 40 });
    const { uuid } = await service.create(OPTION_ID, { name: 'Sin cebolla' });

    expect(isUuid(uuid)).toBe(true);
    expect(store.rows[1]).toMatchObject({ uuid, dishOptionId: OPTION_ID, additionalPrice: 0, sortOrder: 1 });
  });

  it('uses the position of a nested list when no sortOrder is sent', async () => {
    const item = await service.createForOption(OPTION_ID, { name: 'Grande' }, undefined, 4);

    expect(item.sortOrder).toBe(4);
  });

  it('updates only the fields sent and refuses null on a required one', async () => {
    const { uuid } = await service.create(OPTION_ID, { name: 'Queso', additionalPrice: 40 });

    await service.update(RESTAURANT_ID, uuid as string, { additionalPrice: 45 });
    expect(store.rows[0]).toMatchObject({ name: 'Queso', additionalPrice: 45 });

    await expect(
      service.update(RESTAURANT_ID, uuid as string, { name: null } as unknown as UpdateDishOptionItemInput),
    ).rejects.toThrow(new BadRequestException('name cannot be null'));
  });

  it('removes an item, and answers NotFound for an unknown one', async () => {
    const { uuid } = await service.create(OPTION_ID, { name: 'Queso' });

    await service.remove(RESTAURANT_ID, uuid as string);
    expect(store.rows).toHaveLength(0);
    await expect(service.remove(RESTAURANT_ID, uuidv4())).rejects.toThrow(
      new NotFoundException(DISH_OPTION_ITEM_MESSAGES.NOT_FOUND),
    );
  });
});
