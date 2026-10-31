import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { DishesModule } from '../dishes/dishes.module.js';
import { RestaurantsModule } from '../restaurants/restaurants.module.js';
import { ConsoleResolver } from './resolvers/console.resolver.js';
import { ConsoleService } from './services/console.service.js';

// Root console figures: composes restaurants, categories and dishes, read only.
@Module({
  imports: [RestaurantsModule, CategoriesModule, DishesModule],
  providers: [ConsoleService, ConsoleResolver],
})
export class ConsoleModule {}
