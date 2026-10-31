import { Field, Int, ObjectType } from '@nestjs/graphql';
import { Restaurant } from '../../restaurants/restaurants.entity.js';

@ObjectType()
export class DashboardStats {
  @Field(() => Int)
  activeRestaurants: number;

  @Field(() => Int)
  inactiveRestaurants: number;

  @Field(() => Int)
  totalDishes: number;

  @Field(() => [Restaurant])
  latestRestaurants: Restaurant[];
}
