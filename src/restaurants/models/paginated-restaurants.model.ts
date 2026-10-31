import { Field, ObjectType } from '@nestjs/graphql';
import { PageInfo } from '../../common/models/page-info.model.js';
import { Restaurant } from '../restaurants.entity.js';

@ObjectType()
export class PaginatedRestaurants {
  @Field(() => [Restaurant])
  items: Restaurant[];

  @Field(() => PageInfo)
  pageInfo: PageInfo;
}
