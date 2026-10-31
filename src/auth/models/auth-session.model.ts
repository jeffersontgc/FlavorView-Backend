import { Field, ObjectType } from '@nestjs/graphql';
import { User } from '../../users/users.entity.js';

/**
 * Answer of signIn and refreshSession. The refresh token only travels in its
 * httpOnly cookie; the access token is also returned for clients that send it
 * as `Authorization: Bearer`.
 */
@ObjectType()
export class AuthSessionResponse {
  @Field(() => String)
  accessToken: string;

  @Field(() => Date)
  accessTokenExpiresAt: Date;

  @Field(() => User)
  user: User;
}
