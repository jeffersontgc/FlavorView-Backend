import { Field, InputType, Int } from '@nestjs/graphql';
import { IsInt, Max, Min } from 'class-validator';
import { PAGINATION } from '../../utils/constants.js';

// Page of a listing; `take` is capped so no request can load a whole table.
@InputType()
export class PaginationInput {
  @IsInt()
  @Min(1)
  @Field(() => Int, { defaultValue: PAGINATION.DEFAULT_PAGE })
  page: number = PAGINATION.DEFAULT_PAGE;

  @IsInt()
  @Min(1)
  @Max(PAGINATION.MAX_TAKE)
  @Field(() => Int, { defaultValue: PAGINATION.DEFAULT_TAKE })
  take: number = PAGINATION.DEFAULT_TAKE;
}
