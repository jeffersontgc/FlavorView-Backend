import { Field, InputType, Int } from '@nestjs/graphql';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  COLUMN_LENGTH,
  DISH_LIMITS,
  INTEGER_COLUMN_MAX,
} from '../../utils/constants.js';
import { CreateDishOptionItemInput } from './create-dish-option-item.input.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * A group of choices of a dish (e.g. "Término de la carne", "Tamaño"). The
 * selection rules are checked together by the service: a required option
 * needs minSelections ≥ 1, and minSelections ≤ maxSelections.
 */
@InputType()
export class CreateDishOptionInput {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(COLUMN_LENGTH.NAME)
  @Field(() => String)
  name: string;

  @IsOptional()
  @IsBoolean()
  @Field(() => Boolean, { nullable: true, description: 'false when omitted' })
  isRequired?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(DISH_LIMITS.MAX_ITEMS_PER_OPTION)
  @Field(() => Int, { nullable: true, description: '0 when omitted (1 when the option is required)' })
  minSelections?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(DISH_LIMITS.MAX_ITEMS_PER_OPTION)
  @Field(() => Int, { nullable: true, description: '1 when omitted' })
  maxSelections?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(INTEGER_COLUMN_MAX)
  @Field(() => Int, { nullable: true, description: 'After the last option when omitted' })
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(DISH_LIMITS.MAX_ITEMS_PER_OPTION)
  @ValidateNested({ each: true })
  @Type(() => CreateDishOptionItemInput)
  @Field(() => [CreateDishOptionItemInput], {
    nullable: true,
    description: 'Choices created together with the option',
  })
  items?: CreateDishOptionItemInput[];
}
