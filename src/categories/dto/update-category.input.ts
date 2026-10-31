import { InputType, PartialType } from '@nestjs/graphql';
import { CreateCategoryInput } from './create-category.input.js';

// Every field optional; only the ones sent change. The slug only when sent.
@InputType()
export class UpdateCategoryInput extends PartialType(CreateCategoryInput) {}
