import { Field, InputType, OmitType } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import { IsOptional, ValidateNested } from 'class-validator';
import { RestaurantWifiInput } from './restaurant-wifi.input.js';
import { UpdateRestaurantInput } from './update-restaurant.input.js';

/**
 * What an owner may change of their own restaurant: everything but `isActive` and the
 * AR access fields: root enables or disables restaurants and grants 3D dishes.
 * The guests' Wi-Fi is the owner's alone: root never sets nor reads it.
 */
@InputType()
export class UpdateMyRestaurantInput extends OmitType(UpdateRestaurantInput, ['isActive', 'arDishesActive', 'arDishesLimit'] as const) {
  @IsOptional()
  @ValidateNested()
  @Type(() => RestaurantWifiInput)
  @Field(() => RestaurantWifiInput, {
    nullable: true,
    description: 'Guests Wi-Fi of the table card, sent whole; null (or a null ssid) removes it. Unchanged when omitted',
  })
  wifi?: RestaurantWifiInput | null;
}
