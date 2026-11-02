import { UseGuards } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { Throttle } from '@nestjs/throttler';
import { RecordDishViewInput } from '../../analytics_events/dto/record-dish-view.input.js';
import { DishViewedEvent } from '../../analytics_events/events/dish-viewed.event.js';
import { Public } from '../../auth/decorators/public.decorator.js';
import {
  DISH_VIEW_THROTTLE,
  DISH_VIEW_THROTTLER,
  DISH_VIEWED_EVENT,
} from '../../utils/constants.js';
import { DishViewThrottlerGuard } from '../guards/dish-view-throttler.guard.js';
import { MenuService } from '../services/menu.service.js';
import { toDishViewMetadata } from '../utils/to-dish-view-metadata.js';

@Resolver()
export class DishViewResolver {
  constructor(
    private readonly menuService: MenuService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  // A diner opened a dish. Always true for a valid input, found or not, so it reveals nothing about the menu.
  @Public()
  @UseGuards(DishViewThrottlerGuard)
  @Throttle({ [DISH_VIEW_THROTTLER]: DISH_VIEW_THROTTLE })
  @Mutation(() => Boolean)
  async recordDishView(
    @Args('input') input: RecordDishViewInput,
  ): Promise<boolean> {
    const visible = await this.menuService.findVisibleDish(
      input.slug,
      input.dishUuid,
    );
    if (visible) {
      this.eventEmitter.emit(
        DISH_VIEWED_EVENT,
        new DishViewedEvent(
          visible.restaurantId,
          visible.dishId,
          input.sessionId,
          toDishViewMetadata(input.platform),
          new Date(),
        ),
      );
    }
    return true;
  }
}
