import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AnalyticsEventsModule } from '../analytics_events/analytics_events.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { DishesModule } from '../dishes/dishes.module.js';
import { RestaurantsModule } from '../restaurants/restaurants.module.js';
import { DishViewResolver } from './resolvers/dish-view.resolver.js';
import { MenuResolver } from './resolvers/menu.resolver.js';
import { MenuPreviewTokenService } from './services/menu-preview-token.service.js';
import { MenuService } from './services/menu.service.js';

// Public menu: composes restaurants, categories and dishes, read only.
@Module({
  imports: [
    JwtModule.register({}),
    RestaurantsModule,
    CategoriesModule,
    DishesModule,
    AnalyticsEventsModule,
  ],
  providers: [
    MenuService,
    MenuPreviewTokenService,
    MenuResolver,
    DishViewResolver,
  ],
})
export class MenuModule {}
