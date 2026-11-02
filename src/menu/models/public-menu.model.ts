import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import { Currency } from '../../utils/enums/restaurants.js';

/**
 * What a diner sees after scanning the QR. Its own types instead of the
 * entities: no owner, no internal ids, no status flags, no timestamps.
 */
@ObjectType()
export class PublicMenuDishOptionItem {
  @Field(() => String)
  uuid: string;

  @Field(() => String)
  name: string;

  @Field(() => Float, {
    description: 'Added to the dish price, in the main currency',
  })
  additionalPrice: number;
}

@ObjectType()
export class PublicMenuDishOption {
  @Field(() => String)
  uuid: string;

  @Field(() => String)
  name: string;

  @Field(() => Boolean)
  isRequired: boolean;

  @Field(() => Int)
  minSelections: number;

  @Field(() => Int)
  maxSelections: number;

  @Field(() => [PublicMenuDishOptionItem])
  items: PublicMenuDishOptionItem[];
}

@ObjectType()
export class PublicMenuDish {
  @Field(() => String)
  uuid: string;

  @Field(() => String)
  name: string;

  @Field(() => String)
  slug: string;

  @Field(() => String, { nullable: true })
  description: string | null;

  @Field(() => Float, {
    description: 'In the main currency; convert with exchangeRate',
  })
  price: number;

  @Field(() => String, { nullable: true })
  imageUrl: string | null;

  @Field(() => [String], {
    description: 'Every photo of the dish, the main one (imageUrl) first',
  })
  imageUrls: string[];

  @Field(() => String, {
    nullable: true,
    description: '.glb model (Android and web viewer)',
  })
  modelGlbUrl: string | null;

  @Field(() => String, {
    nullable: true,
    description: '.usdz model (iOS AR Quick Look)',
  })
  modelUsdzUrl: string | null;

  @Field(() => [PublicMenuDishOption])
  options: PublicMenuDishOption[];
}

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

  @Field(() => String, { nullable: true, description: 'Lucide icon name' })
  icon: string | null;

  @Field(() => [PublicMenuDish], {
    description: 'Available dishes in menu order',
  })
  dishes: PublicMenuDish[];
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

  @Field(() => String, {
    nullable: true,
    description: 'Accent color (#RRGGBB); the client falls back to its default',
  })
  brandColor: string | null;

  @Field(() => Currency, { description: 'Currency prices are stored in' })
  currency: Currency;

  @Field(() => [Currency], {
    description: 'Currencies the diner can switch to',
  })
  supportedCurrencies: Currency[];

  @Field(() => Float)
  exchangeRate: number;

  @Field(() => MenuTemplate, { description: 'Layout the owner picked' })
  menuTemplate: MenuTemplate;

  @Field(() => String, {
    nullable: true,
    description:
      'Dish the impacto template highlights (most viewed lately); null for the other templates',
  })
  featuredDishUuid: string | null;

  @Field(() => [PublicMenuCategory], {
    description: 'Active categories, in menu order',
  })
  categories: PublicMenuCategory[];

  @Field(() => Date, {
    description:
      'Latest change to the restaurant, its active categories or their dishes (sitemap lastmod, share image version)',
  })
  updatedAt: Date;
}
