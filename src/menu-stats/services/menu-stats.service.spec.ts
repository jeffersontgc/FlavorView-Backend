import { Test } from '@nestjs/testing';
import { CategoriesService } from '../../categories/services/categories.service.js';
import type { Dish } from '../../dishes/entity/dishes.entity.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import { RECENT_DISHES_LIMIT } from '../../utils/constants.js';
import { MenuStatsService } from './menu-stats.service.js';

const RESTAURANT_ID = 4;
const RECENT = [{ uuid: 'a' }, { uuid: 'b' }] as Dish[];

describe('MenuStatsService', () => {
  const categoriesService = {
    countByRestaurant: vi.fn(async (_restaurantId: number) => ({
      total: 5,
      active: 3,
    })),
  };
  const dishesService = {
    getMenuCounts: vi.fn(async (_restaurantId: number) => ({
      total: 12,
      available: 9,
      withModel: 4,
      withoutImage: 2,
    })),
    findRecent: vi.fn(async (_restaurantId: number, _limit: number) => RECENT),
  };
  let service: MenuStatsService;

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MenuStatsService,
        { provide: CategoriesService, useValue: categoriesService },
        { provide: DishesService, useValue: dishesService },
      ],
    }).compile();
    service = moduleRef.get(MenuStatsService);
  });

  it('derives the unavailable dishes and hidden categories from the counts', async () => {
    await expect(service.getMenuStats(RESTAURANT_ID)).resolves.toEqual({
      dishesCount: 12,
      availableDishesCount: 9,
      unavailableDishesCount: 3,
      dishesWithModelCount: 4,
      dishesWithoutImageCount: 2,
      categoriesCount: 5,
      hiddenCategoriesCount: 2,
      recentDishes: RECENT,
    });
  });

  it("asks only for the session restaurant's figures and the latest dishes", async () => {
    await service.getMenuStats(RESTAURANT_ID);

    expect(categoriesService.countByRestaurant).toHaveBeenCalledWith(
      RESTAURANT_ID,
    );
    expect(dishesService.getMenuCounts).toHaveBeenCalledWith(RESTAURANT_ID);
    expect(dishesService.findRecent).toHaveBeenCalledWith(
      RESTAURANT_ID,
      RECENT_DISHES_LIMIT,
    );
  });

  it('answers zeros for an empty menu', async () => {
    categoriesService.countByRestaurant.mockResolvedValueOnce({
      total: 0,
      active: 0,
    });
    dishesService.getMenuCounts.mockResolvedValueOnce({
      total: 0,
      available: 0,
      withModel: 0,
      withoutImage: 0,
    });
    dishesService.findRecent.mockResolvedValueOnce([]);

    await expect(service.getMenuStats(RESTAURANT_ID)).resolves.toMatchObject({
      dishesCount: 0,
      unavailableDishesCount: 0,
      hiddenCategoriesCount: 0,
      recentDishes: [],
    });
  });
});
