import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RestaurantConfig } from './restaurant-configs.entity.js';
import { RestaurantConfigsService } from './services/restaurant-configs.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([RestaurantConfig])],
  providers: [RestaurantConfigsService],
  exports: [RestaurantConfigsService],
})
export class RestaurantConfigsModule {}
