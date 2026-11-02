import { Injectable } from '@nestjs/common';
import { GqlThrottlerGuard } from '../../common/guards/gql-throttler.guard.js';
import {
  DISH_VIEW_THROTTLE,
  DISH_VIEW_THROTTLER,
} from '../../utils/constants.js';

/**
 * Dish view limit per client IP (inherited tracker; the request is read from
 * the GraphQL context). It only evaluates its own throttler, whatever the app
 * registers globally.
 */
@Injectable()
export class DishViewThrottlerGuard extends GqlThrottlerGuard {
  async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [{ name: DISH_VIEW_THROTTLER, ...DISH_VIEW_THROTTLE }];
  }
}
