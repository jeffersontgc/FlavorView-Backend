import { Module } from '@nestjs/common';
import { RestaurantsModule } from '../restaurants/restaurants.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { ImageUploadsController } from './image-uploads.controller.js';
import { ImageUploadsService } from './image-uploads.service.js';

@Module({
  imports: [StorageModule, RestaurantsModule],
  controllers: [ImageUploadsController],
  providers: [ImageUploadsService],
})
export class UploadsModule {}
