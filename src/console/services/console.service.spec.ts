import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import { Restaurant } from '../../restaurants/restaurants.entity.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import { LATEST_RESTAURANTS_LIMIT, RESTAURANT_MESSAGES } from '../../utils/constants.js';
import { ConsoleService } from './console.service.js';

const RESTAURANT_ID = 10;

describe('ConsoleService', () => {
  let service: ConsoleService;
  const latestRestaurants = [Object.assign(new Restaurant(), { id: 1, uuid: uuidv4(), name: 'Café Ñandú' })];
  const restaurantService = {
    findByUuid: vi.fn(),
    getArQuota: vi.fn(async () => ({ active: true, limit: 20, used: 2, remaining: 18 })),
    countByState: vi.fn(async () => ({ active: 3, inactive: 1 })),
    findLatest: vi.fn(async () => latestRestaurants),
  };
  const categoriesService = { countByRestaurant: vi.fn(async () => ({ total: 4, active: 3 })) };
  const dishesService = {
    countByRestaurant: vi.fn(async () => ({ total: 9, available: 7 })),
    countAll: vi.fn(async () => 12),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ConsoleService,
        { provide: RestaurantService, useValue: restaurantService },
        { provide: CategoriesService, useValue: categoriesService },
        { provide: DishesService, useValue: dishesService },
      ],
    }).compile();
    service = moduleRef.get(ConsoleService);
  });

  describe('getDashboardStats', () => {
    it('composes the counts and the latest restaurants', async () => {
      await expect(service.getDashboardStats()).resolves.toEqual({
        activeRestaurants: 3,
        inactiveRestaurants: 1,
        totalDishes: 12,
        latestRestaurants,
      });
      expect(restaurantService.findLatest).toHaveBeenCalledWith(LATEST_RESTAURANTS_LIMIT);
      expect(LATEST_RESTAURANTS_LIMIT).toBe(5);
    });
  });

  describe('getRestaurantSummary', () => {
    it('counts the categories and dishes of the restaurant found by uuid', async () => {
      const uuid = uuidv4();
      restaurantService.findByUuid.mockResolvedValueOnce(Object.assign(new Restaurant(), { id: RESTAURANT_ID, uuid }));

      await expect(service.getRestaurantSummary(uuid)).resolves.toEqual({
        categoriesCount: 4,
        activeCategoriesCount: 3,
        dishesCount: 9,
        availableDishesCount: 7,
        arDishesUsedCount: 2,
      });
      expect(categoriesService.countByRestaurant).toHaveBeenCalledWith(RESTAURANT_ID);
      expect(dishesService.countByRestaurant).toHaveBeenCalledWith(RESTAURANT_ID);
    });

    it('rejects an unknown restaurant without counting anything', async () => {
      restaurantService.findByUuid.mockRejectedValueOnce(new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND));

      await expect(service.getRestaurantSummary(uuidv4())).rejects.toThrow(NotFoundException);
      expect(categoriesService.countByRestaurant).not.toHaveBeenCalled();
      expect(dishesService.countByRestaurant).not.toHaveBeenCalled();
    });
  });
});
