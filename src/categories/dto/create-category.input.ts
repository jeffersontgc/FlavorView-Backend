import { Field, InputType, Int } from '@nestjs/graphql';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CATEGORY_ICONS,
  COLUMN_LENGTH,
  INTEGER_COLUMN_MAX,
} from '../../utils/constants.js';
import { SLUG_PATTERN } from '../../utils/utils.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * A category of the owner's restaurant. The restaurant is not part of the
 * input: it comes from the owner's session.
 */
@InputType()
export class CreateCategoryInput {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(COLUMN_LENGTH.NAME)
  @Field(() => String, {
    description: 'Name shown on the menu (e.g. "Entradas")',
  })
  name: string;

  @IsOptional()
  @Matches(SLUG_PATTERN, {
    message: 'slug must be lower-case words joined by dashes',
  })
  @MaxLength(COLUMN_LENGTH.SLUG)
  @Field(() => String, {
    nullable: true,
    description:
      'Unique within the restaurant; generated from the name when omitted',
  })
  slug?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Field(() => String, { nullable: true })
  description?: string;

  @IsOptional()
  @IsIn(CATEGORY_ICONS)
  @Field(() => String, {
    nullable: true,
    description:
      'Icon shown next to the name (a Lucide name from the allowed list); null removes it',
  })
  icon?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(INTEGER_COLUMN_MAX)
  @Field(() => Int, {
    nullable: true,
    description: 'Position on the menu; after the last category when omitted',
  })
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  @Field(() => Boolean, {
    nullable: true,
    description:
      'Active when omitted on creation; left unchanged when omitted on update',
  })
  isActive?: boolean;
}
