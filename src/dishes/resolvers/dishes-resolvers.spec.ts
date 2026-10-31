import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import type { AuthUser } from '../../types/auth.js';
import { PAGINATION } from '../../utils/constants.js';
import { Role, ROLES_KEY } from '../../utils/roles.js';
import { DishOptionItemsService } from '../services/dish_option_items.service.js';
import { DishOptionsService } from '../services/dish_options.service.js';
import { DishesService } from '../services/dishes.service.js';
import { DishesResolver } from './dish.resolver.js';
import { DishOptionItemsResolver } from './dish_option_items.resolver.js';
import { DishOptionsResolver } from './dish_options.resolver.js';

const OWN_RESTAURANT_ID = 10;
const owner: AuthUser = {
  id: 2,
  uuid: uuidv4(),
  email: 'owner@example.com',
  role: Role.OWNER,
  restaurantId: OWN_RESTAURANT_ID,
  restaurantUuid: uuidv4(),
  sessionId: 1,
  sessionUuid: uuidv4(),
};

const rolesOf = (prototype: object, handler: string) =>
  new Reflector().get<Role[]>(ROLES_KEY, (prototype as Record<string, () => unknown>)[handler]);

describe('dishes resolvers', () => {
  const dishesService = {
    findPage: vi.fn(async () => ({ items: [], pageInfo: {} })),
    findByUuid: vi.fn(async () => ({ id: 7 })),
  };
  const optionsService = {
    create: vi.fn(async () => ({ status: 'ok' })),
    findByUuid: vi.fn(async () => ({ id: 3 })),
  };
  const itemsService = { create: vi.fn(async () => ({ status: 'ok' })) };
  let dishesResolver: DishesResolver;
  let optionsResolver: DishOptionsResolver;
  let itemsResolver: DishOptionItemsResolver;

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishesResolver,
        DishOptionsResolver,
        DishOptionItemsResolver,
        { provide: DishesService, useValue: dishesService },
        { provide: DishOptionsService, useValue: optionsService },
        { provide: DishOptionItemsService, useValue: itemsService },
      ],
    }).compile();
    dishesResolver = moduleRef.get(DishesResolver);
    optionsResolver = moduleRef.get(DishOptionsResolver);
    itemsResolver = moduleRef.get(DishOptionItemsResolver);
  });

  it('every operation is only for owners', () => {
    const handlers: Array<[object, string[]]> = [
      [DishesResolver.prototype, ['myDishes', 'myDish', 'createDish', 'updateDish', 'removeDish']],
      [DishOptionsResolver.prototype, ['createDishOption', 'updateDishOption', 'removeDishOption']],
      [DishOptionItemsResolver.prototype, ['createDishOptionItem', 'updateDishOptionItem', 'removeDishOptionItem']],
    ];
    for (const [prototype, names] of handlers) {
      for (const name of names) expect(rolesOf(prototype, name)).toEqual([Role.OWNER]);
    }
  });

  it('lists the dishes of the session restaurant with default filter and page', async () => {
    await dishesResolver.myDishes(owner);

    expect(dishesService.findPage).toHaveBeenCalledWith(
      OWN_RESTAURANT_ID,
      {},
      { page: PAGINATION.DEFAULT_PAGE, take: PAGINATION.DEFAULT_TAKE },
    );
  });

  it('resolves the dish inside the session restaurant before creating an option', async () => {
    const dishUuid = uuidv4();
    const args = { name: 'Término' };

    await optionsResolver.createDishOption(owner, dishUuid, args);

    expect(dishesService.findByUuid).toHaveBeenCalledWith(OWN_RESTAURANT_ID, dishUuid);
    expect(optionsService.create).toHaveBeenCalledWith(7, args);
  });

  it('resolves the option inside the session restaurant before creating an item', async () => {
    const optionUuid = uuidv4();
    const args = { name: 'Queso' };

    await itemsResolver.createDishOptionItem(owner, optionUuid, args);

    expect(optionsService.findByUuid).toHaveBeenCalledWith(OWN_RESTAURANT_ID, optionUuid);
    expect(itemsService.create).toHaveBeenCalledWith(3, args);
  });
});
