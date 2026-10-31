import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module.js';
import { RestaurantResolver } from './resolvers/restaurant.resolver.js';
import { Restaurant } from './restaurants.entity.js';
import { RestaurantService } from './services/restaurant.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Restaurant]), UsersModule],
  providers: [RestaurantService, RestaurantResolver],
  exports: [RestaurantService],
})
export class RestaurantsModule {}
