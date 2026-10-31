import { Field, Float, InputType } from '@nestjs/graphql';
import { IsNumber, Max, Min } from 'class-validator';
import { DISH_SCAN_LIMITS } from '../../utils/constants.js';

@InputType()
export class SubmitDishScanInput {
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(DISH_SCAN_LIMITS.MIN_PLATE_DIAMETER_CM)
  @Max(DISH_SCAN_LIMITS.MAX_PLATE_DIAMETER_CM)
  @Field(() => Float, { description: 'Real plate diameter in cm (10-60)' })
  plateDiameterCm: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(DISH_SCAN_LIMITS.MAX_COVERAGE_PERCENT)
  @Field(() => Float, { description: 'Capture coverage in percent (0-100)' })
  coverage: number;
}
