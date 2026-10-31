import { Field, Float, ObjectType } from '@nestjs/graphql';
import { Currency } from '../../utils/enums/restaurants.js';

/**
 * What a diner sees after scanning the QR. Its own types instead of the
 * entities: no owner, no internal ids, no status flags, no timestamps.
 */
@ObjectType()
export class PublicMenuCategory {
  @Field(() => String)
  uuid: string;

  @Field(() => String)
  name: string;

  @Field(() => String)
  slug: string;

  @Field(() => String, { nullable: true })
  description: string | null;
}

@ObjectType()
export class PublicMenu {
  @Field(() => String)
  name: string;

  @Field(() => String)
  slug: string;

  @Field(() => String, { nullable: true })
  logoUrl: string | null;

  @Field(() => String, { nullable: true })
  coverImageUrl: string | null;

  @Field(() => String, { nullable: true })
  address: string | null;

  @Field(() => String, { nullable: true })
  city: string | null;

  @Field(() => String, { nullable: true })
  country: string | null;

  @Field(() => String, { nullable: true })
  phone: string | null;

  @Field(() => Currency, { description: 'Currency prices are stored in' })
  currency: Currency;

  @Field(() => [Currency], { description: 'Currencies the diner can switch to' })
  supportedCurrencies: Currency[];

  @Field(() => Float)
  exchangeRate: number;

  @Field(() => [PublicMenuCategory], { description: 'Active categories, in menu order' })
  categories: PublicMenuCategory[];
}
