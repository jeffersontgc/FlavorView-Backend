import { Injectable } from '@nestjs/common';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import { LATEST_RESTAURANTS_LIMIT } from '../../utils/constants.js';
import type { DashboardStats } from '../models/dashboard-stats.model.js';
import type { RestaurantSummary } from '../models/restaurant-summary.model.js';

/**
 * Figures for the root console. Every figure is a SQL COUNT owned by the
 * module of the data; this service only composes them.
 */
@Injectable()
export class ConsoleService {
  constructor(
    private readonly restaurantService: RestaurantService,
    private readonly categoriesService: CategoriesService,
    private readonly dishesService: DishesService,
  ) {}

  async getRestaurantSummary(uuid: string): Promise<RestaurantSummary> {
    const restaurant = await this.restaurantService.findByUuid(uuid);
    const [categories, dishes, arQuota] = await Promise.all([
      this.categoriesService.countByRestaurant(restaurant.id),
      this.dishesService.countByRestaurant(restaurant.id),
      this.restaurantService.getArQuota(restaurant.id),
    ]);

    return {
      categoriesCount: categories.total,
      activeCategoriesCount: categories.active,
      dishesCount: dishes.total,
      availableDishesCount: dishes.available,
      arDishesUsedCount: arQuota.used,
    };
  }

  async getDashboardStats(): Promise<DashboardStats> {
    const [states, totalDishes, latestRestaurants] = await Promise.all([
      this.restaurantService.countByState(),
      this.dishesService.countAll(),
      this.restaurantService.findLatest(LATEST_RESTAURANTS_LIMIT),
    ]);

    return {
      activeRestaurants: states.active,
      inactiveRestaurants: states.inactive,
      totalDishes,
      latestRestaurants,
    };
  }
}
