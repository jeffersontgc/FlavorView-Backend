import { Injectable } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { AnalyticsEventType } from '../../utils/enums/analytics_events.js';
import type { DishViewedEvent } from '../events/dish-viewed.event.js';
import { AnalyticsEventsRepository } from '../repositories/analytics-events.repository.js';

@Injectable()
export class AnalyticsEventsService {
  constructor(private readonly eventsRepository: AnalyticsEventsRepository) {}

  recordDishView(event: DishViewedEvent): Promise<void> {
    return this.eventsRepository.save({
      uuid: uuidv4(),
      restaurantId: event.restaurantId,
      dishId: event.dishId,
      eventType: AnalyticsEventType.DISH_VIEW,
      sessionId: event.sessionId,
      metadata: event.metadata,
      createdAt: event.occurredAt,
    });
  }
}
