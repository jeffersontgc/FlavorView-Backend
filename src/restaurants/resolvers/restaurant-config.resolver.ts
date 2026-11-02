import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import { Restaurant } from '../restaurants.entity.js';
import { resolveRestaurantConfig } from '../utils/resolve-restaurant-config.js';

// Restaurant.config when the restaurant was loaded without its config.
@Resolver(() => Restaurant)
export class RestaurantConfigResolver {
  constructor(private readonly configsService: RestaurantConfigsService) {}

  @ResolveField(() => RestaurantConfig)
  config(@Parent() restaurant: Restaurant): Promise<RestaurantConfig> {
    return resolveRestaurantConfig(restaurant, this.configsService);
  }
}
