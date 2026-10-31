import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class RestaurantSummary {
  @Field(() => Int)
  categoriesCount: number;

  @Field(() => Int)
  activeCategoriesCount: number;

  @Field(() => Int)
  dishesCount: number;

  @Field(() => Int)
  availableDishesCount: number;

  @Field(() => Int, { description: 'Live dishes that consumed a 3D (AR) slot' })
  arDishesUsedCount: number;
}
