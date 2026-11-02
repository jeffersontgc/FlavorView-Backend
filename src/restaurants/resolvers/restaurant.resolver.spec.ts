import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import type { AuthUser } from '../../types/auth.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import { Currency, RestaurantState } from '../../utils/enums/restaurants.js';
import { Role, ROLES_KEY } from '../../utils/roles.js';
import { RestaurantsFilterInput } from '../dto/restaurants-filter.input.js';
import { RestaurantService } from '../services/restaurant.service.js';
import { RestaurantResolver } from './restaurant.resolver.js';

const OWN_RESTAURANT_UUID = uuidv4();

const owner: AuthUser = {
  id: 2,
  uuid: uuidv4(),
  email: 'owner@example.com',
  role: Role.OWNER,
  restaurantId: 10,
  restaurantUuid: OWN_RESTAURANT_UUID,
  sessionId: 1,
  sessionUuid: uuidv4(),
};

describe('RestaurantResolver', () => {
  let resolver: RestaurantResolver;
  const restaurantService = {
    findByUuid: vi.fn(async (uuid: string) => ({ uuid })),
    findPage: vi.fn(async () => ({ items: [], pageInfo: {} })),
    create: vi.fn(async () => ({ status: 'ok', uuid: uuidv4() })),
    update: vi.fn(async (uuid: string) => ({ status: 'ok', uuid })),
    remove: vi.fn(async (uuid: string) => ({ status: 'ok', uuid })),
  };

  const restaurantConfigsService = {
    updateMenuTemplate: vi.fn(
      async (_restaurantId: number, menuTemplate: MenuTemplate) => ({
        menuTemplate,
      }),
    ),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        RestaurantResolver,
        { provide: RestaurantService, useValue: restaurantService },
        {
          provide: RestaurantConfigsService,
          useValue: restaurantConfigsService,
        },
      ],
    }).compile();
    resolver = moduleRef.get(RestaurantResolver);
  });

  it('declares who may call each operation', () => {
    const reflector = new Reflector();
    const rolesOf = (handler: keyof RestaurantResolver) =>
      reflector.get<Role[]>(ROLES_KEY, RestaurantResolver.prototype[handler]);

    expect(rolesOf('restaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('restaurants')).toEqual([Role.ROOT]);
    expect(rolesOf('createRestaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('deactivateOwner')).toEqual([Role.ROOT]);
    expect(rolesOf('activateOwner')).toEqual([Role.ROOT]);
    expect(rolesOf('updateRestaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('removeRestaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('myRestaurant')).toEqual([Role.OWNER]);
    expect(rolesOf('updateMyRestaurant')).toEqual([Role.OWNER]);
    expect(rolesOf('updateMyMenuTemplate')).toEqual([Role.OWNER]);
  });

  it('lists restaurants with the default filter and page when args are omitted', async () => {
    await resolver.restaurants();

    expect(restaurantService.findPage).toHaveBeenCalledWith(
      new RestaurantsFilterInput(),
      new PaginationInput(),
    );
  });

  it('passes the given filter and pagination to the listing', async () => {
    const filter = Object.assign(new RestaurantsFilterInput(), {
      search: 'cafe',
      state: RestaurantState.INACTIVE,
    });
    const pagination = Object.assign(new PaginationInput(), {
      page: 2,
      take: 5,
    });

    await resolver.restaurants(filter, pagination);

    expect(restaurantService.findPage).toHaveBeenCalledWith(filter, pagination);
  });

  it('reads the owner restaurant from the session', async () => {
    await expect(resolver.myRestaurant(owner)).resolves.toEqual({
      uuid: OWN_RESTAURANT_UUID,
    });
    expect(restaurantService.findByUuid).toHaveBeenCalledWith(
      OWN_RESTAURANT_UUID,
    );
  });

  it('updates the owner restaurant from the session, never another one', async () => {
    const args = {
      name: 'Nuevo nombre',
      exchangeRate: 37,
      currency: Currency.NIO,
    };

    await expect(resolver.updateMyRestaurant(owner, args)).resolves.toEqual({
      status: 'ok',
      uuid: OWN_RESTAURANT_UUID,
    });
    expect(restaurantService.update).toHaveBeenCalledWith(
      OWN_RESTAURANT_UUID,
      args,
    );
  });

  it('changes the template of the session restaurant, never another one', async () => {
    await expect(
      resolver.updateMyMenuTemplate(owner, MenuTemplate.FEED),
    ).resolves.toEqual({
      menuTemplate: MenuTemplate.FEED,
    });
    expect(restaurantConfigsService.updateMenuTemplate).toHaveBeenCalledWith(
      owner.restaurantId,
      MenuTemplate.FEED,
    );
  });

  it('refuses to change the template of an owner session without restaurant', () => {
    expect(() =>
      resolver.updateMyMenuTemplate(
        { ...owner, restaurantId: null },
        MenuTemplate.FEED,
      ),
    ).toThrow(NotFoundException);
    expect(restaurantConfigsService.updateMenuTemplate).not.toHaveBeenCalled();
  });

  it('answers NotFound to an owner session without restaurant', async () => {
    expect(() =>
      resolver.myRestaurant({ ...owner, restaurantUuid: null }),
    ).toThrow(NotFoundException);
    expect(restaurantService.findByUuid).not.toHaveBeenCalled();
  });
});
