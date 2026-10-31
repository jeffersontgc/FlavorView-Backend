import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DishOptionItem } from './entity/dish_option_items.entity.js';
import { DishOption } from './entity/dish_options.entity.js';
import { Dish } from './entity/dishes.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Dish, DishOption, DishOptionItem])],
})
export class DishesModule {}
