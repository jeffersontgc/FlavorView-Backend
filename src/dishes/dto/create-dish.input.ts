import { Field, Float, InputType, Int } from '@nestjs/graphql';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  COLUMN_LENGTH,
  DISH_LIMITS,
  INTEGER_COLUMN_MAX,
  MODEL_URL_PATTERNS,
  MONEY_COLUMN,
  MONEY_MAX,
  UUID_VERSION,
} from '../../utils/constants.js';
import { SLUG_PATTERN } from '../../utils/utils.js';
import { CreateDishOptionInput } from './create-dish-option.input.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Photos and models may also come from our own storage, which is plain http on localhost in development:
// the service then checks that a non-https URL is under the storage base.
const STORED_OR_HTTPS_URL = { protocols: ['https', 'http'], require_protocol: true, require_tld: false };

/**
 * A dish of the owner's restaurant. The category is chosen by uuid and must
 * belong to that restaurant; options (with their items) can be sent here and
 * are created in the same transaction.
 */
@InputType()
export class CreateDishInput {
  @IsUUID(UUID_VERSION)
  @Field(() => String, { description: 'Category of the owner restaurant the dish goes in' })
  categoryUuid: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(COLUMN_LENGTH.NAME)
  @Field(() => String)
  name: string;

  @IsOptional()
  @Matches(SLUG_PATTERN, { message: 'slug must be lower-case words joined by dashes' })
  @MaxLength(COLUMN_LENGTH.SLUG)
  @Field(() => String, {
    nullable: true,
    description: 'Unique within the category; generated from the name when omitted',
  })
  slug?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Field(() => String, { nullable: true })
  description?: string;

  @IsNumber({ maxDecimalPlaces: MONEY_COLUMN.scale })
  @Min(0)
  @Max(MONEY_MAX)
  @Field(() => Float, { description: 'Base price, in the restaurant main currency' })
  price: number;

  @IsOptional()
  @IsUrl(STORED_OR_HTTPS_URL)
  @MaxLength(COLUMN_LENGTH.URL)
  @Field(() => String, {
    nullable: true,
    description: 'Main photo; must be one of imageUrls when both are sent (the first one when omitted)',
  })
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(DISH_LIMITS.MAX_PHOTOS)
  @ArrayUnique()
  @IsUrl(STORED_OR_HTTPS_URL, { each: true })
  @MaxLength(COLUMN_LENGTH.URL, { each: true })
  @Field(() => [String], { nullable: true, description: 'Photo gallery in order (at most 5, no duplicates)' })
  imageUrls?: string[];

  @IsOptional()
  @IsUrl(STORED_OR_HTTPS_URL)
  @Matches(MODEL_URL_PATTERNS.GLB, { message: 'modelGlbUrl must point to a .glb file' })
  @MaxLength(COLUMN_LENGTH.URL)
  @Field(() => String, { nullable: true, description: '.glb model (Android and web viewer)' })
  modelGlbUrl?: string;

  @IsOptional()
  @IsUrl(STORED_OR_HTTPS_URL)
  @Matches(MODEL_URL_PATTERNS.USDZ, { message: 'modelUsdzUrl must point to a .usdz file' })
  @MaxLength(COLUMN_LENGTH.URL)
  @Field(() => String, { nullable: true, description: '.usdz model (iOS AR Quick Look)' })
  modelUsdzUrl?: string;

  @IsOptional()
  @IsBoolean()
  @Field(() => Boolean, { nullable: true, description: 'false marks it as sold out (true when omitted)' })
  isAvailable?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(INTEGER_COLUMN_MAX)
  @Field(() => Int, { nullable: true, description: 'After the last dish of the category when omitted' })
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(DISH_LIMITS.MAX_OPTIONS_PER_DISH)
  @ValidateNested({ each: true })
  @Type(() => CreateDishOptionInput)
  @Field(() => [CreateDishOptionInput], {
    nullable: true,
    description: 'Options (with their items) created together with the dish',
  })
  options?: CreateDishOptionInput[];
}
