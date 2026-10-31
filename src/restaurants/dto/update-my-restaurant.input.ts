import { InputType, OmitType } from '@nestjs/graphql';
import { UpdateRestaurantInput } from './update-restaurant.input.js';

/**
 * What an owner may change of their own restaurant: everything but `isActive` and the
 * AR access fields: root enables or disables restaurants and grants 3D dishes.
 */
@InputType()
export class UpdateMyRestaurantInput extends OmitType(UpdateRestaurantInput, ['isActive', 'arDishesActive', 'arDishesLimit'] as const) {}
