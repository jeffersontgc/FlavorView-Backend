import { InputType, OmitType } from '@nestjs/graphql';
import { UpdateRestaurantInput } from './update-restaurant.input.js';

/**
 * What an owner may change of their own restaurant: everything but `isActive`,
 * the switch the root console uses to enable or disable restaurants.
 */
@InputType()
export class UpdateMyRestaurantInput extends OmitType(UpdateRestaurantInput, ['isActive'] as const) {}
