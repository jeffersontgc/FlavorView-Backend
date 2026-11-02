import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsEvent } from './analytics_events.entity.js';
import { DishViewedListener } from './listeners/dish-viewed.listener.js';
import { AnalyticsEventsRepository } from './repositories/analytics-events.repository.js';
import { AnalyticsEventsService } from './services/analytics_events.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([AnalyticsEvent])],
  providers: [
    AnalyticsEventsRepository,
    AnalyticsEventsService,
    DishViewedListener,
  ],
  exports: [AnalyticsEventsRepository, AnalyticsEventsService],
})
export class AnalyticsEventsModule {}
