import { InputType, OmitType, PartialType } from '@nestjs/graphql';
import { CreateRestaurantInput } from './create-restaurant.input.js';

/**
 * Every field optional; only the ones sent change. The slug only changes when
 * sent explicitly: it is the URL printed on the restaurant's QR codes. Owners
 * are not edited here (createRestaurantOwner adds one).
 */
@InputType()
export class UpdateRestaurantInput extends PartialType(
  OmitType(CreateRestaurantInput, ['owner'] as const),
) {}
