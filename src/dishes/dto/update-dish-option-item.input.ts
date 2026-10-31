import { InputType, PartialType } from '@nestjs/graphql';
import { CreateDishOptionItemInput } from './create-dish-option-item.input.js';

// Every field optional; only the ones sent change.
@InputType()
export class UpdateDishOptionItemInput extends PartialType(CreateDishOptionItemInput) {}
