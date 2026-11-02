import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AnalyticsEventsRepository } from '../../analytics_events/repositories/analytics-events.repository.js';
import { CategoriesService } from '../../categories/services/categories.service.js';
import { DishesService } from '../../dishes/services/dishes.service.js';
import type { Dish } from '../../dishes/entity/dishes.entity.js';
import type { Restaurant } from '../../restaurants/restaurants.entity.js';
import { RestaurantService } from '../../restaurants/services/restaurant.service.js';
import {
  FEATURED_DISH_WINDOW_DAYS,
  MENU_ERROR_CODES,
  MENU_MESSAGES,
  MS_PER_DAY,
  PUBLIC_MENU_INDEX,
} from '../../utils/constants.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import { RestaurantStatus } from '../../utils/enums/restaurants.js';
import { SLUG_PATTERN } from '../../utils/utils.js';
import type { PublicMenuRef } from '../models/public-menu-ref.model.js';
import type { PublicMenu } from '../models/public-menu.model.js';
import { pickFeaturedDish } from '../utils/pick-featured-dish.js';
import { toPublicMenu } from '../utils/to-public-menu.js';
import { MenuPreviewTokenService } from './menu-preview-token.service.js';

export interface VisibleDish {
  restaurantId: number;
  dishId: number;
}

// Switched off by root (config.isActive) or by its owner being deactivated (status).
const isServing = (restaurant: Restaurant): boolean =>
  restaurant.config.isActive && restaurant.status === RestaurantStatus.ACTIVE;

/**
 * The public menu (read only). It composes the restaurant, its categories and
 * their dishes, so none of those modules depends on the others. Three queries
 * whatever the size of the menu.
 */
@Injectable()
export class MenuService {
  // The menu index is the same for every caller (crawlers through the web app's sitemap): one query per TTL.
  // The promise is kept, so concurrent callers share one query; a failed one is not kept.
  private menuIndex: {
    refs: Promise<PublicMenuRef[]>;
    expiresAt: number;
  } | null = null;

  constructor(
    private readonly restaurantService: RestaurantService,
    private readonly categoriesService: CategoriesService,
    private readonly dishesService: DishesService,
    private readonly analyticsEventsRepository: AnalyticsEventsRepository,
    private readonly menuPreviewTokenService: MenuPreviewTokenService,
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

    return this.composeMenu(restaurant, restaurant.config.menuTemplate);
  }

  /**
   * The menu of the restaurant the token was issued for, rendered with the requested
   * template, even when the restaurant is not being served yet (the owner's preview).
   */
  async findPreview(
    token: string,
    template: MenuTemplate,
  ): Promise<PublicMenu> {
    const restaurantUuid = this.menuPreviewTokenService.verify(token);
    const restaurant = await this.restaurantService.findByUuid(restaurantUuid);
    return this.composeMenu(restaurant, template);
  }

  // Active categories with their available dishes; the featured dish only matters to the impacto template.
  private async composeMenu(
    restaurant: Restaurant,
    template: MenuTemplate,
  ): Promise<PublicMenu> {
    const categories = await this.categoriesService.findActiveByRestaurant(
      restaurant.id,
    );
    const dishes = await this.dishesService.findForMenu(
      categories.map((category) => category.id),
    );
    const featuredDishUuid =
      template === MenuTemplate.IMPACTO
        ? await this.findFeaturedDishUuid(restaurant.id, dishes)
        : null;
    return toPublicMenu(
      restaurant,
      categories,
      dishes,
      template,
      featuredDishUuid,
    );
  }

  private async findFeaturedDishUuid(
    restaurantId: number,
    visibleDishes: Dish[],
  ): Promise<string | null> {
    if (visibleDishes.length === 0) return null;
    const since = new Date(Date.now() - FEATURED_DISH_WINDOW_DAYS * MS_PER_DAY);
    const views = await this.analyticsEventsRepository.countDishViewsSince(
      restaurantId,
      since,
    );
    return pickFeaturedDish(visibleDishes, views);
  }

  /**
   * The dish a diner opened, only when the menu of the slug is being served and
   * shows it; null otherwise (the caller answers the same either way).
   */
  async findVisibleDish(
    slug: string,
    dishUuid: string,
  ): Promise<VisibleDish | null> {
    const restaurant = await this.restaurantService.findLiveBySlug(slug);
    if (!restaurant || !isServing(restaurant)) return null;
    const dish = await this.dishesService.findVisibleByUuid(
      restaurant.id,
      dishUuid,
    );
    return dish ? { restaurantId: restaurant.id, dishId: dish.id } : null;
  }

  /** Every menu that is being served, for search engines (sitemap). */
  listMenuRefs(): Promise<PublicMenuRef[]> {
    const now = Date.now();
    if (this.menuIndex && this.menuIndex.expiresAt > now)
      return this.menuIndex.refs;
    const refs = this.restaurantService.findServingMenuRefs(
      PUBLIC_MENU_INDEX.MAX_REFS,
    );
    const entry = { refs, expiresAt: now + PUBLIC_MENU_INDEX.CACHE_TTL_MS };
    this.menuIndex = entry;
    // Only evicts the failed entry: the caller still gets the rejection through `refs`
    void refs.catch(() => {
      if (this.menuIndex === entry) this.menuIndex = null;
    });
    return refs;
  }
}
