import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import type { Restaurant } from '../../restaurants/restaurants.entity.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import { MENU_ERROR_CODES, MENU_MESSAGES } from '../../utils/constants.js';
import { RestaurantStatus } from '../../utils/enums/restaurants.js';
import { SLUG_PATTERN } from '../../utils/utils.js';
import type { PublicMenu } from '../models/public-menu.model.js';
import { toPublicMenu } from '../utils/to-public-menu.js';

// Switched off by root (isActive) or by its owner being deactivated (status).
const isServing = (restaurant: Restaurant): boolean =>
  restaurant.isActive && restaurant.status === RestaurantStatus.ACTIVE;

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
      ? await this.restaurantService.findLiveBySlug(slug)
      : null;
    if (!restaurant) throw new NotFoundException(MENU_MESSAGES.NOT_FOUND);
    // The QR exists, so saying "not serving now" reveals nothing; the error carries no restaurant data.
    // The Apollo driver only forwards the `code` when `statusCode` is present too.
    if (!isServing(restaurant)) {
      throw new NotFoundException({
        statusCode: HttpStatus.NOT_FOUND,
        code: MENU_ERROR_CODES.UNAVAILABLE,
        message: MENU_MESSAGES.UNAVAILABLE,
      });
    }

    const categories = await this.categoriesService.findActiveByRestaurant(restaurant.id);
    const dishes = await this.dishesService.findForMenu(categories.map((category) => category.id));
    return toPublicMenu(restaurant, categories, dishes);
  }
}
