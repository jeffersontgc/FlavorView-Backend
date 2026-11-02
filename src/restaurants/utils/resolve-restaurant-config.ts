import type { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import type { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import type { Restaurant } from '../restaurants.entity.js';

// The relation is only loaded on some query paths (not, for example, through Category.restaurant).
export const resolveRestaurantConfig = (
  restaurant: Restaurant,
  configsService: RestaurantConfigsService,
): Promise<RestaurantConfig> =>
  restaurant.config
    ? Promise.resolve(restaurant.config)
    : configsService.findByRestaurantId(restaurant.id);
