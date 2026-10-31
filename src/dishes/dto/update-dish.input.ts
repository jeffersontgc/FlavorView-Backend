import { Field, InputType, OmitType, PartialType } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import { IsDate, IsOptional } from 'class-validator';
import { CreateDishInput } from './create-dish.input.js';

/**
 * Every field optional; only the ones sent change. `categoryUuid` moves the
 * dish to another category of the same restaurant. Options are managed with
 * their own operations.
 */
@InputType()
export class UpdateDishInput extends PartialType(OmitType(CreateDishInput, ['options'] as const)) {
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @Field(() => Date, {
    nullable: true,
    description: 'The dish `updatedAt` the edit started from: a dish changed since then is refused (conflict)',
  })
  expectedUpdatedAt?: Date;
}
