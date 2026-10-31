import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from '../categories/categories.module.js';
import { DishScansModule } from '../dish-scans/dish-scans.module.js';
import { DishOptionItem } from './entity/dish_option_items.entity.js';
import { DishOption } from './entity/dish_options.entity.js';
import { Dish } from './entity/dishes.entity.js';
import { DishesResolver } from './resolvers/dish.resolver.js';
import { DishOptionItemsResolver } from './resolvers/dish_option_items.resolver.js';
import { DishOptionsResolver } from './resolvers/dish_options.resolver.js';
import { DishOptionItemsService } from './services/dish_option_items.service.js';
import { DishOptionsService } from './services/dish_options.service.js';
import { DishesService } from './services/dishes.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Dish, DishOption, DishOptionItem]), CategoriesModule, StorageModule, DishScansModule],
  providers: [
    DishesService,
    DishOptionsService,
    DishOptionItemsService,
    DishesResolver,
    DishOptionsResolver,
    DishOptionItemsResolver,
  ],
  exports: [DishesService],
})
export class DishesModule {}
