import { Field, ObjectType } from '@nestjs/graphql';
import { PageInfo } from '../../common/models/page-info.model.js';
import { Dish } from '../entity/dishes.entity.js';

@ObjectType()
export class PaginatedDishes {
  @Field(() => [Dish])
  items: Dish[];

  @Field(() => PageInfo)
  pageInfo: PageInfo;
}
