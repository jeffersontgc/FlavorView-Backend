import { Injectable, NotFoundException } from '@nestjs/common';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import { MENU_MESSAGES } from '../../utils/constants.js';
import { SLUG_PATTERN } from '../../utils/utils.js';
import type { PublicMenu } from '../models/public-menu.model.js';
import { toPublicMenu } from '../utils/to-public-menu.js';

/**
 * The public menu (read only). It composes the restaurant, its categories and
 * their dishes, so none of those modules depends on the others. Three queries
 * whatever the size of the menu.
 */
@Injectable()
export class MenuService {
  constructor(
    private readonly restaurantService: RestaurantService,
    private readonly categoriesService: CategoriesService,
    private readonly dishesService: DishesService,
  ) {}

  async findBySlug(slug: string): Promise<PublicMenu> {
    // A value that cannot be a slug never reaches the database.
    const restaurant = SLUG_PATTERN.test(slug)
      ? await this.restaurantService.findVisibleBySlug(slug)
      : null;
    if (!restaurant) throw new NotFoundException(MENU_MESSAGES.NOT_FOUND);

    const categories = await this.categoriesService.findActiveByRestaurant(restaurant.id);
    const dishes = await this.dishesService.findForMenu(categories.map((category) => category.id));
    return toPublicMenu(restaurant, categories, dishes);
  }
}
