import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { DISH_OPTION_MESSAGES } from '../../utils/constants.js';
import { DishOption } from '../entity/dish_options.entity.js';
import { DishOptionItemsService } from './dish_option_items.service.js';
import { DishOptionsService } from './dish_options.service.js';

const RESTAURANT_ID = 10;
const DISH_ID = 7;

// In-memory Repository<DishOption>, the same instance inside and outside the
// transaction manager.
const buildStore = () => {
  const rows: DishOption[] = [];
  const repository = {
    create: vi.fn((data: Partial<DishOption>) => Object.assign(new DishOption(), data)),
    save: vi.fn(async (option: DishOption) => {
      if (!option.id) {
        option.id = rows.length + 1;
        rows.push(option);
      }
      return option;
    }),
    maximum: vi.fn(async (_column: string, where: { dishId: number }) => {
      const orders = rows.filter((row) => row.dishId === where.dishId).map((row) => row.sortOrder);
      return orders.length ? Math.max(...orders) : null;
    }),
    findOne: vi.fn(async ({ where }: { where: { uuid: string } }) => rows.find((row) => row.uuid === where.uuid) ?? null),
    merge: vi.fn((target: DishOption, ...sources: Partial<DishOption>[]) => Object.assign(target, ...sources)),
    delete: vi.fn(async ({ id }: { id: number }) => {
      rows.splice(rows.findIndex((row) => row.id === id), 1);
    }),
  };
  const manager = { getRepository: () => repository } as unknown as EntityManager;
  const queryRunner = {
    manager,
    connect: vi.fn(),
    startTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
    release: vi.fn(),
  };
  return { rows, repository, manager, dataSource: { createQueryRunner: () => queryRunner }, queryRunner };
};

describe('DishOptionsService', () => {
  let service: DishOptionsService;
  let store: ReturnType<typeof buildStore>;
  const itemsService = { createForOption: vi.fn(async () => ({})) };

  beforeEach(async () => {
    vi.clearAllMocks();
    store = buildStore();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishOptionsService,
        { provide: getRepositoryToken(DishOption), useValue: store.repository },
        { provide: DataSource, useValue: store.dataSource },
        { provide: DishOptionItemsService, useValue: itemsService },
      ],
    }).compile();
    service = moduleRef.get(DishOptionsService);
  });

  it('creates an option with default rules after the last one of the dish', async () => {
    await service.createForDish(DISH_ID, { name: 'Salsa' }, store.manager);
    const created = await service.createForDish(DISH_ID, { name: 'Término', isRequired: true }, store.manager);

    expect(isUuid(created.uuid)).toBe(true);
    expect(created).toMatchObject({ dishId: DISH_ID, isRequired: true, minSelections: 1, maxSelections: 1, sortOrder: 1 });
  });

  it('creates its items on the same manager, in the order sent', async () => {
    const items = [{ name: 'Tres cuartos' }, { name: 'Bien cocido' }];

    const option = await service.createForDish(DISH_ID, { name: 'Término', isRequired: true, items }, store.manager);

    expect(itemsService.createForOption).toHaveBeenNthCalledWith(1, option.id, items[0], store.manager, 0);
    expect(itemsService.createForOption).toHaveBeenNthCalledWith(2, option.id, items[1], store.manager, 1);
  });

  it('refuses inconsistent rules before writing anything', async () => {
    await expect(
      service.createForDish(DISH_ID, { name: 'Mal', isRequired: true, minSelections: 0 }, store.manager),
    ).rejects.toThrow(new BadRequestException(DISH_OPTION_MESSAGES.REQUIRED_WITHOUT_MIN));
    expect(store.rows).toHaveLength(0);
  });

  it('create() runs in a transaction and returns the option uuid', async () => {
    const result = await service.create(DISH_ID, { name: 'Tamaño' });

    expect(result).toEqual({ status: 'ok', uuid: store.rows[0].uuid });
    expect(store.queryRunner.commitTransaction).toHaveBeenCalled();
    expect(store.queryRunner.release).toHaveBeenCalled();
  });

  it('checks the rules of an update against the stored values', async () => {
    const option = await service.createForDish(DISH_ID, { name: 'Extras', maxSelections: 3 }, store.manager);

    await expect(service.update(RESTAURANT_ID, option.uuid, { minSelections: 4, isRequired: true })).rejects.toThrow(
      new BadRequestException(DISH_OPTION_MESSAGES.MIN_ABOVE_MAX),
    );
    await service.update(RESTAURANT_ID, option.uuid, { isRequired: true, minSelections: 2 });
    expect(store.rows[0]).toMatchObject({ isRequired: true, minSelections: 2, maxSelections: 3 });
  });

  it('removes an option, and answers NotFound for an unknown one', async () => {
    const option = await service.createForDish(DISH_ID, { name: 'Salsa' }, store.manager);

    await service.remove(RESTAURANT_ID, option.uuid);
    expect(store.rows).toHaveLength(0);
    await expect(service.remove(RESTAURANT_ID, option.uuid)).rejects.toThrow(
      new NotFoundException(DISH_OPTION_MESSAGES.NOT_FOUND),
    );
  });
});
