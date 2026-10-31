import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import type { AuthUser } from '../../types/auth.js';
import { Currency } from '../../utils/enums/restaurants.js';
import { Role, ROLES_KEY } from '../../utils/roles.js';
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
    create: vi.fn(async () => ({ status: 'ok', uuid: uuidv4() })),
    update: vi.fn(async (uuid: string) => ({ status: 'ok', uuid })),
    remove: vi.fn(async (uuid: string) => ({ status: 'ok', uuid })),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [RestaurantResolver, { provide: RestaurantService, useValue: restaurantService }],
    }).compile();
    resolver = moduleRef.get(RestaurantResolver);
  });

  it('declares who may call each operation', () => {
    const reflector = new Reflector();
    const rolesOf = (handler: keyof RestaurantResolver) =>
      reflector.get<Role[]>(ROLES_KEY, RestaurantResolver.prototype[handler]);

    expect(rolesOf('restaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('createRestaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('deactivateOwner')).toEqual([Role.ROOT]);
    expect(rolesOf('activateOwner')).toEqual([Role.ROOT]);
    expect(rolesOf('updateRestaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('removeRestaurant')).toEqual([Role.ROOT]);
    expect(rolesOf('myRestaurant')).toEqual([Role.OWNER]);
    expect(rolesOf('updateMyRestaurant')).toEqual([Role.OWNER]);
  });

  it('reads the owner restaurant from the session', async () => {
    await expect(resolver.myRestaurant(owner)).resolves.toEqual({ uuid: OWN_RESTAURANT_UUID });
    expect(restaurantService.findByUuid).toHaveBeenCalledWith(OWN_RESTAURANT_UUID);
  });

  it('updates the owner restaurant from the session, never another one', async () => {
    const args = { name: 'Nuevo nombre', exchangeRate: 37, currency: Currency.NIO };

    await expect(resolver.updateMyRestaurant(owner, args)).resolves.toEqual({
      status: 'ok',
      uuid: OWN_RESTAURANT_UUID,
    });
    expect(restaurantService.update).toHaveBeenCalledWith(OWN_RESTAURANT_UUID, args);
  });

  it('answers NotFound to an owner session without restaurant', async () => {
    expect(() => resolver.myRestaurant({ ...owner, restaurantUuid: null })).toThrow(NotFoundException);
    expect(restaurantService.findByUuid).not.toHaveBeenCalled();
  });
});
