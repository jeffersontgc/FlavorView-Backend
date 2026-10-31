import { Field, Int, ObjectType } from '@nestjs/graphql';
import { DishScanStatus } from '../../utils/enums/dish-scans.js';

// The newest scan of a dish when it needs the owner's eye (in progress or
// ready to review): Inicio lists them with a link to the dish.
@ObjectType()
export class DishScanNotice {
  @Field(() => String)
  scanUuid: string;

  @Field(() => DishScanStatus)
  status: DishScanStatus;

  @Field(() => Int, {
    description: 'User-facing step (1-5) of the processing screen',
  })
  stage: number;

  @Field(() => String)
  dishUuid: string;

  @Field(() => String)
  dishName: string;

  @Field(() => String)
  categoryUuid: string;

  @Field(() => Date)
  createdAt: Date;
}
