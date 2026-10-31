import { Field, Float, InputType, Int } from '@nestjs/graphql';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  COLUMN_LENGTH,
  INTEGER_COLUMN_MAX,
  MONEY_COLUMN,
  MONEY_MAX,
} from '../../utils/constants.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// One choice of a dish option (e.g. "Tres cuartos" of "Término de la carne").
@InputType()
export class CreateDishOptionItemInput {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(COLUMN_LENGTH.NAME)
  @Field(() => String)
  name: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: MONEY_COLUMN.scale })
  @Min(0)
  @Max(MONEY_MAX)
  @Field(() => Float, {
    nullable: true,
    description: 'Added to the dish price when chosen, in the main currency (0 when omitted)',
  })
  additionalPrice?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(INTEGER_COLUMN_MAX)
  @Field(() => Int, { nullable: true, description: 'After the last item when omitted' })
  sortOrder?: number;
}
