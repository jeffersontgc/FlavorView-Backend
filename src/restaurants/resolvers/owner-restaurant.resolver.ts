import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../../types/auth.js';
import { OwnerRestaurant } from '../models/owner-restaurant.model.js';
import { RestaurantWifi } from '../models/restaurant-wifi.model.js';
import type { Restaurant } from '../restaurants.entity.js';
import { toOwnerWifi } from '../utils/restaurant-wifi.js';

// Fields only the owner's own restaurant (myRestaurant) has.
@Resolver(() => OwnerRestaurant)
export class OwnerRestaurantResolver {
  // Field resolvers skip the guards: toOwnerWifi checks the session owns the restaurant.
  @ResolveField(() => RestaurantWifi, { nullable: true, description: 'Guests Wi-Fi of the table card; null when not set' })
  wifi(@Parent() restaurant: Restaurant, @CurrentUser() user: AuthUser | undefined): RestaurantWifi | null {
    return toOwnerWifi(restaurant, user);
  }
}
