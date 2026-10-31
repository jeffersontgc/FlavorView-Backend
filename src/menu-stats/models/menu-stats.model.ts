import { Field, Int, ObjectType } from '@nestjs/graphql';
import { Dish } from '../../dishes/entity/dishes.entity.js';

@ObjectType()
export class MenuStats {
  @Field(() => Int)
  dishesCount: number;

  @Field(() => Int)
  availableDishesCount: number;

  @Field(() => Int)
  unavailableDishesCount: number;

  @Field(() => Int)
  dishesWithModelCount: number;

  @Field(() => Int)
  dishesWithoutImageCount: number;

  @Field(() => Int)
  categoriesCount: number;

  @Field(() => Int)
  hiddenCategoriesCount: number;

  @Field(() => [Dish], { description: 'Dishes edited last, newest first' })
  recentDishes: Dish[];
}
