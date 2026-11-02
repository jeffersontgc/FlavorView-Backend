import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Dish } from '../dishes/entity/dishes.entity.js';
import { RestaurantConfigsModule } from '../restaurant-configs/restaurant-configs.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { UsersModule } from '../users/users.module.js';
import { OwnerRestaurantConfigResolver } from './resolvers/owner-restaurant-config.resolver.js';
import { OwnerRestaurantResolver } from './resolvers/owner-restaurant.resolver.js';
import { RestaurantConfigResolver } from './resolvers/restaurant-config.resolver.js';
import { RestaurantResolver } from './resolvers/restaurant.resolver.js';
import { Restaurant } from './restaurants.entity.js';
import { RestaurantService } from './services/restaurant.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Restaurant, Dish]),
    UsersModule,
    StorageModule,
    RestaurantConfigsModule,
  ],
  providers: [
    RestaurantService,
    RestaurantResolver,
    OwnerRestaurantResolver,
    RestaurantConfigResolver,
    OwnerRestaurantConfigResolver,
  ],
  exports: [RestaurantService],
})
export class RestaurantsModule {}
