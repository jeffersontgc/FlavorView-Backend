import { Field, InputType } from '@nestjs/graphql';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { COLUMN_LENGTH } from '../../utils/constants.js';
import { RestaurantState } from '../../utils/enums/restaurants.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Filters of the root restaurant listing; all optional and combinable.
@InputType()
export class RestaurantsFilterInput {
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(COLUMN_LENGTH.NAME)
  @Field(() => String, { nullable: true, description: 'Part of the restaurant name' })
  search?: string;

  @IsOptional()
  @IsEnum(RestaurantState)
  @Field(() => RestaurantState, { nullable: true })
  state?: RestaurantState;
}
