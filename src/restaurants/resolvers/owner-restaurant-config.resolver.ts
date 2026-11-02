import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import { OwnerRestaurant } from '../models/owner-restaurant.model.js';
import type { Restaurant } from '../restaurants.entity.js';
import { resolveRestaurantConfig } from '../utils/resolve-restaurant-config.js';

// OwnerRestaurant is its own GraphQL type: field resolvers of Restaurant do not reach it.
@Resolver(() => OwnerRestaurant)
export class OwnerRestaurantConfigResolver {
  constructor(private readonly configsService: RestaurantConfigsService) {}

  @ResolveField(() => RestaurantConfig)
  config(@Parent() restaurant: Restaurant): Promise<RestaurantConfig> {
    return resolveRestaurantConfig(restaurant, this.configsService);
  }
}
