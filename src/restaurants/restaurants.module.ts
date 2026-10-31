import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Dish } from '../dishes/entity/dishes.entity.js';
import { UsersModule } from '../users/users.module.js';
import { RestaurantResolver } from './resolvers/restaurant.resolver.js';
import { Restaurant } from './restaurants.entity.js';
import { RestaurantService } from './services/restaurant.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Restaurant, Dish]), UsersModule],
  providers: [RestaurantService, RestaurantResolver],
  exports: [RestaurantService],
})
export class RestaurantsModule {}
