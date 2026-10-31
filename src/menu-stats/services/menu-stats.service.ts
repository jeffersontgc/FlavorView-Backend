import { Injectable } from '@nestjs/common';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import { RECENT_DISHES_LIMIT } from '../../utils/constants.js';
import type { MenuStats } from '../models/menu-stats.model.js';

/**
 * Figures of one restaurant's menu for the owner panel. Every figure is a SQL
 * COUNT owned by the module of the data; this service only composes them.
 */
@Injectable()
export class MenuStatsService {
  constructor(
    private readonly categoriesService: CategoriesService,
    private readonly dishesService: DishesService,
  ) {}

  async getMenuStats(restaurantId: number): Promise<MenuStats> {
    const [categories, dishes, recentDishes] = await Promise.all([
      this.categoriesService.countByRestaurant(restaurantId),
      this.dishesService.getMenuCounts(restaurantId),
      this.dishesService.findRecent(restaurantId, RECENT_DISHES_LIMIT),
    ]);

    return {
      dishesCount: dishes.total,
      availableDishesCount: dishes.available,
      unavailableDishesCount: dishes.total - dishes.available,
      dishesWithModelCount: dishes.withModel,
      dishesWithoutImageCount: dishes.withoutImage,
      categoriesCount: categories.total,
      hiddenCategoriesCount: categories.total - categories.active,
      recentDishes,
    };
  }
}
