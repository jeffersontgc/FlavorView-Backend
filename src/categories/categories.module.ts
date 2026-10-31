import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DishScansModule } from '../dish-scans/dish-scans.module.js';
import { Category } from './categories.entity.js';
import { CategoriesResolver } from './resolvers/categories.resolve.js';
import { CategoriesService } from './services/categories.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Category]), DishScansModule],
  providers: [CategoriesService, CategoriesResolver],
  exports: [CategoriesService],
})
export class CategoriesModule {}
