import { Field, InputType } from '@nestjs/graphql';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { COLUMN_LENGTH } from '../../utils/constants.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Filters of the root owner listing; all optional and combinable.
@InputType()
export class OwnersFilterInput {
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(COLUMN_LENGTH.NAME)
  @Field(() => String, { nullable: true, description: 'Part of the owner full name or email' })
  search?: string;

  @IsOptional()
  @IsBoolean()
  @Field(() => Boolean, { nullable: true })
  isActive?: boolean;
}
