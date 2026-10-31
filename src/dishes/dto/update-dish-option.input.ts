import { InputType, OmitType, PartialType } from '@nestjs/graphql';
import { CreateDishOptionInput } from './create-dish-option.input.js';

// Every field optional; items are managed with their own operations.
@InputType()
export class UpdateDishOptionInput extends PartialType(
  OmitType(CreateDishOptionInput, ['items'] as const),
) {}
