import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DISH_VIEWED_EVENT } from '../../utils/constants.js';
import { DishViewedEvent } from '../events/dish-viewed.event.js';
import { AnalyticsEventsService } from '../services/analytics_events.service.js';

@Injectable()
export class DishViewedListener {
  private readonly logger = new Logger(DishViewedListener.name);

  constructor(
    private readonly analyticsEventsService: AnalyticsEventsService,
  ) {}

  // Background work: nobody awaits it, so a failure is logged and never re-thrown.
  @OnEvent(DISH_VIEWED_EVENT, { async: true })
  async handleDishViewed(event: DishViewedEvent): Promise<void> {
    try {
      await this.analyticsEventsService.recordDishView(event);
    } catch (error) {
      this.logger.error(
        `Could not record the view of dish ${event.dishId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
