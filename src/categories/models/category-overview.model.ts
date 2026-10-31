import { Field, Int, ObjectType } from '@nestjs/graphql';
import { PageInfo } from '../../common/models/page-info.model.js';
import { Category } from '../categories.entity.js';

// A category (with its restaurant) and how many live dishes it holds.
@ObjectType()
export class CategoryOverview {
  @Field(() => Category)
  category: Category;

  @Field(() => Int)
  dishesCount: number;
}

@ObjectType()
export class PaginatedCategoryOverviews {
  @Field(() => [CategoryOverview])
  items: CategoryOverview[];

  @Field(() => PageInfo)
  pageInfo: PageInfo;
}
