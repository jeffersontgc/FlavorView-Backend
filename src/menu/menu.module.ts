import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { RestaurantsModule } from '../restaurants/restaurants.module.js';
import { MenuResolver } from './resolvers/menu.resolver.js';
import { MenuService } from './services/menu.service.js';

// Public menu: composes restaurants and categories, read only.
@Module({
  imports: [RestaurantsModule, CategoriesModule],
  providers: [MenuService, MenuResolver],
})
export class MenuModule {}
