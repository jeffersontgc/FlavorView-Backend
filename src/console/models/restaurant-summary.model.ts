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
}
