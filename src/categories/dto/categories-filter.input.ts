import { Field, InputType } from '@nestjs/graphql';
import { IsOptional, IsUUID } from 'class-validator';
import { UUID_VERSION } from '../../utils/constants.js';

// Filters of the root category listing.
@InputType()
export class CategoriesFilterInput {
  @IsOptional()
  @IsUUID(UUID_VERSION)
  @Field(() => String, { nullable: true, description: 'Only the categories of this restaurant' })
  restaurantUuid?: string;
}
