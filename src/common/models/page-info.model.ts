import { Field, Int, ObjectType } from '@nestjs/graphql';

// Pagination block of a listing (utils/pagination.ts formatResponse).
@ObjectType()
export class PageInfo {
  @Field(() => Int)
  total: number;

  @Field(() => Int)
  currentPage: number;

  @Field(() => Int, { nullable: true })
  nextPage: number | null;

  @Field(() => Int, { nullable: true })
  prevPage: number | null;

  @Field(() => Int)
  lastPage: number;
}
