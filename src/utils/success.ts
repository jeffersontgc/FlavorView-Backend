import { Field, ObjectType, Int } from '@nestjs/graphql';

@ObjectType()
export class SuccessReponse {
  @Field(() => String)
  status: string;

  @Field(() => String, { nullable: true })
  message?: string;

  @Field(() => String, { nullable: true })
  uuid?: string;

  @Field(() => String, { nullable: true })
  tenantUuid?: string;

  @Field(() => String, { nullable: true })
  edutech_game_uuid?: string;
}
