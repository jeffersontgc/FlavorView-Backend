import { Field, ObjectType } from '@nestjs/graphql';
import { WifiSecurity } from '../../utils/enums/restaurants.js';

// Guests' Wi-Fi of the owner's table card. Owner only: never part of a public or root type.
@ObjectType()
export class RestaurantWifi {
  @Field(() => String)
  ssid: string;

  @Field(() => String, { nullable: true, description: 'Null for an open network (NONE)' })
  password: string | null;

  @Field(() => WifiSecurity)
  security: WifiSecurity;

  @Field(() => Boolean)
  hidden: boolean;
}
