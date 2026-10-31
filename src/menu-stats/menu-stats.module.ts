import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { DishesModule } from '../dishes/dishes.module.js';
import { MenuStatsResolver } from './resolvers/menu-stats.resolver.js';
import { MenuStatsService } from './services/menu-stats.service.js';

// Owner panel figures: composes categories and dishes, read only.
@Module({
  imports: [CategoriesModule, DishesModule],
  providers: [MenuStatsService, MenuStatsResolver],
})
export class MenuStatsModule {}
