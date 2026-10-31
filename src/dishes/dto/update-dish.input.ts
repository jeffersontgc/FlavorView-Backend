import { InputType, OmitType, PartialType } from '@nestjs/graphql';
import { CreateDishInput } from './create-dish.input.js';

/**
 * Every field optional; only the ones sent change. `categoryUuid` moves the
 * dish to another category of the same restaurant. Options are managed with
 * their own operations.
 */
@InputType()
export class UpdateDishInput extends PartialType(OmitType(CreateDishInput, ['options'] as const)) {}
