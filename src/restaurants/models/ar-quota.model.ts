import { Field, Int, ObjectType } from '@nestjs/graphql';

// 3D (AR) dishes a restaurant may have, as negotiated with root.
@ObjectType()
export class ArQuota {
  @Field(() => Boolean)
  active: boolean;

  @Field(() => Int)
  limit: number;

  @Field(() => Int, { description: 'Live dishes that already consumed a slot' })
  used: number;

  @Field(() => Int, { description: 'Never negative, even if root lowered the limit below used' })
  remaining: number;
}
