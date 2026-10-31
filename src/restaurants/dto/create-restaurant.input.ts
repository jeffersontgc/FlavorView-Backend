import { Field, Float, InputType, Int } from '@nestjs/graphql';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsInt,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CreateOwnerInput } from '../../users/dto/create-owner.input.js';
import {
  AR_DISHES_LIMIT_MAX,
  COLUMN_LENGTH,
  EXCHANGE_RATE_COLUMN,
  EXCHANGE_RATE_MAX,
} from '../../utils/constants.js';
import { Currency } from '../../utils/enums/restaurants.js';
import { HEX_COLOR_PATTERN, SLUG_PATTERN } from '../../utils/utils.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

@InputType()
export class CreateRestaurantInput {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(COLUMN_LENGTH.NAME)
  @Field(() => String, { description: 'Commercial name' })
  name: string;

  @IsOptional()
  @Matches(SLUG_PATTERN, { message: 'slug must be lower-case words joined by dashes' })
  @MaxLength(COLUMN_LENGTH.SLUG)
  @Field(() => String, {
    nullable: true,
    description: 'Public menu URL (/menu/{slug}); generated from the name when omitted',
  })
  slug?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(COLUMN_LENGTH.URL)
  @Field(() => String, { nullable: true })
  logoUrl?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(COLUMN_LENGTH.URL)
  @Field(() => String, { nullable: true })
  coverImageUrl?: string;

  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, { message: 'brandColor must be a hex color like #1A2B3C' })
  @Field(() => String, { nullable: true, description: 'Brand accent color, #RRGGBB' })
  brandColor?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Field(() => String, { nullable: true })
  address?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(COLUMN_LENGTH.LOCATION)
  @Field(() => String, { nullable: true })
  city?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(COLUMN_LENGTH.LOCATION)
  @Field(() => String, { nullable: true })
  country?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(COLUMN_LENGTH.PHONE)
  @Field(() => String, { nullable: true })
  phone?: string;

  @IsEnum(Currency)
  @Field(() => Currency, { description: 'Currency prices are stored in' })
  currency: Currency;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsEnum(Currency, { each: true })
  @Field(() => [Currency], { description: 'Currencies the menu can switch to' })
  supportedCurrencies: Currency[];

  @IsNumber({ maxDecimalPlaces: EXCHANGE_RATE_COLUMN.scale })
  @IsPositive()
  @Max(EXCHANGE_RATE_MAX)
  @Field(() => Float, { description: 'Units of the main currency per secondary one' })
  exchangeRate: number;

  @IsOptional()
  @IsBoolean()
  @Field(() => Boolean, {
    nullable: true,
    description: 'Active when omitted on creation; left unchanged when omitted on update',
  })
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  @Field(() => Boolean, { nullable: true, description: '3D (AR) dishes enabled; off when omitted' })
  arDishesActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(AR_DISHES_LIMIT_MAX)
  @Field(() => Int, { nullable: true, description: 'Dishes with a 3D model allowed; 0 when omitted' })
  arDishesLimit?: number;

  // Required: a restaurant never exists without an owner to manage it.
  @IsDefined()
  @ValidateNested()
  @Type(() => CreateOwnerInput)
  @Field(() => CreateOwnerInput, {
    description: 'Owner account, created together with the restaurant (same transaction)',
  })
  owner: CreateOwnerInput;
}
