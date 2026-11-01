import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import type { Restaurant } from '../../restaurants/restaurants.entity.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import { MENU_ERROR_CODES, MENU_MESSAGES, PUBLIC_MENU_INDEX } from '../../utils/constants.js';
import { RestaurantStatus } from '../../utils/enums/restaurants.js';
import { SLUG_PATTERN } from '../../utils/utils.js';
import type { PublicMenuRef } from '../models/public-menu-ref.model.js';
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
  // The menu index is the same for every caller (crawlers through the web app's sitemap): one query per TTL.
  // The promise is kept, so concurrent callers share one query; a failed one is not kept.
  private menuIndex: { refs: Promise<PublicMenuRef[]>; expiresAt: number } | null = null;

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

  /** Every menu that is being served, for search engines (sitemap). */
  listMenuRefs(): Promise<PublicMenuRef[]> {
    const now = Date.now();
    if (this.menuIndex && this.menuIndex.expiresAt > now) return this.menuIndex.refs;
    const refs = this.restaurantService.findServingMenuRefs(PUBLIC_MENU_INDEX.MAX_REFS);
    const entry = { refs, expiresAt: now + PUBLIC_MENU_INDEX.CACHE_TTL_MS };
    this.menuIndex = entry;
    // Only evicts the failed entry: the caller still gets the rejection through `refs`
    void refs.catch(() => {
      if (this.menuIndex === entry) this.menuIndex = null;
    });
    return refs;
  }
}
