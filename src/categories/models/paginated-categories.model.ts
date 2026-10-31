import { Field, ObjectType } from '@nestjs/graphql';
import { PageInfo } from '../../common/models/page-info.model.js';
import { Category } from '../categories.entity.js';

@ObjectType()
export class PaginatedCategories {
  @Field(() => [Category])
  items: Category[];

  @Field(() => PageInfo)
  pageInfo: PageInfo;
}
