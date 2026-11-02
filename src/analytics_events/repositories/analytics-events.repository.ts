import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AnalyticsEventType } from '../../utils/enums/analytics_events.js';
import { AnalyticsEvent } from '../analytics_events.entity.js';

export interface DishViewCount {
  dishId: number;
  views: number;
}

@Injectable()
export class AnalyticsEventsRepository {
  constructor(
    @InjectRepository(AnalyticsEvent)
    private readonly eventRepo: Repository<AnalyticsEvent>,
  ) {}

  async save(event: Partial<AnalyticsEvent>): Promise<void> {
    await this.eventRepo.save(this.eventRepo.create(event));
  }

  // Views per dish of the restaurant since the date, in one grouped query (events of deleted dishes have no dish).
  async countDishViewsSince(
    restaurantId: number,
    since: Date,
  ): Promise<DishViewCount[]> {
    const rows = await this.eventRepo
      .createQueryBuilder('event')
      .select('event.dishId', 'dishId')
      .addSelect('COUNT(*)', 'views')
      .where('event.restaurantId = :restaurantId', { restaurantId })
      .andWhere('event.eventType = :eventType', {
        eventType: AnalyticsEventType.DISH_VIEW,
      })
      .andWhere('event.createdAt >= :since', { since })
      .andWhere('event.dishId IS NOT NULL')
      .groupBy('event.dishId')
      .getRawMany<{ dishId: number; views: string }>();

    return rows.map((row) => ({
      dishId: row.dishId,
      views: Number(row.views),
    }));
  }
}
