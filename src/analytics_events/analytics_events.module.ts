import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsEvent } from './analytics_events.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([AnalyticsEvent])],
})
export class AnalyticsEventsModule {}
