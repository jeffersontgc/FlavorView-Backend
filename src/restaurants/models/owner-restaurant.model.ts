import { ObjectType } from '@nestjs/graphql';
import { Restaurant } from '../restaurants.entity.js';

/**
 * The restaurant as its own owner sees it (myRestaurant): every Restaurant field plus
 * the guests' Wi-Fi (OwnerRestaurantResolver). Root and public types never have it.
 */
@ObjectType({ description: 'The owner\'s own restaurant, with its guests Wi-Fi' })
export class OwnerRestaurant extends Restaurant {}
