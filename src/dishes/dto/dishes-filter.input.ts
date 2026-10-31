import { Field, InputType } from '@nestjs/graphql';
import { IsOptional, IsUUID } from 'class-validator';
import { UUID_VERSION } from '../../utils/constants.js';

@InputType()
export class DishesFilterInput {
  @IsOptional()
  @IsUUID(UUID_VERSION)
  @Field(() => String, { nullable: true, description: 'Only the dishes of this category' })
  categoryUuid?: string;
}
