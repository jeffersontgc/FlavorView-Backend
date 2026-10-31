import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { DishesModule } from '../dishes/dishes.module.js';
import { RestaurantsModule } from '../restaurants/restaurants.module.js';
import { MenuResolver } from './resolvers/menu.resolver.js';
import { MenuService } from './services/menu.service.js';

// Public menu: composes restaurants, categories and dishes, read only.
@Module({
  imports: [RestaurantsModule, CategoriesModule, DishesModule],
  providers: [MenuService, MenuResolver],
})
export class MenuModule {}
