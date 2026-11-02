import { Field, InputType } from '@nestjs/graphql';
import { IsIn, IsOptional, IsUUID, Matches, MaxLength } from 'class-validator';
import {
  COLUMN_LENGTH,
  DISH_VIEW_PLATFORMS,
  UUID_VERSION,
} from '../../utils/constants.js';
import { SLUG_PATTERN } from '../../utils/utils.js';

// A diner opened a dish: nothing here is trusted until the dish is found among the visible ones.
@InputType()
export class RecordDishViewInput {
  @Matches(SLUG_PATTERN, {
    message: 'slug must be lower-case words joined by dashes',
  })
  @MaxLength(COLUMN_LENGTH.SLUG)
  @Field(() => String, {
    description: 'Slug of the restaurant whose menu is open',
  })
  slug: string;

  @IsUUID(UUID_VERSION)
  @Field(() => String)
  dishUuid: string;

  @IsUUID(UUID_VERSION)
  @Field(() => String, { description: 'Anonymous id of the diner visit' })
  sessionId: string;

  @IsOptional()
  @IsIn(DISH_VIEW_PLATFORMS)
  @Field(() => String, {
    nullable: true,
    description: DISH_VIEW_PLATFORMS.join(', '),
  })
  platform?: string;
}
