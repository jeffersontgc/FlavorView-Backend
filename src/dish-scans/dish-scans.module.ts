import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelProcessingModule } from '../model-processing/model-processing.module.js';
import { PhotogrammetryModule } from '../photogrammetry/photogrammetry.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { DishScanCleanup } from './dish-scan-cleanup.service.js';
import { DishScanPhotosController } from './dish-scan-photos.controller.js';
import { DishScanPhoto } from './dish-scan-photos.entity.js';
import { DishScan } from './dish-scans.entity.js';
import { DishScansRepository } from './dish-scans.repository.js';
import { DishScansService } from './dish-scans.service.js';
import { DishScansResolver } from './resolvers/dish-scans.resolver.js';
import { KiriWebhookController } from './webhooks/kiri-webhook.controller.js';
import { KiriWebhookService } from './webhooks/kiri-webhook.service.js';
import { DishScanPipeline } from './worker/dish-scan-pipeline.service.js';
import { DishScanQueueRepository } from './worker/dish-scan-queue.repository.js';
import { DishScanWorker } from './worker/dish-scan.worker.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([DishScan, DishScanPhoto]),
    StorageModule,
    PhotogrammetryModule,
    ModelProcessingModule,
  ],
  controllers: [DishScanPhotosController, KiriWebhookController],
  providers: [
    DishScansService,
    DishScanCleanup,
    DishScansRepository,
    DishScansResolver,
    DishScanQueueRepository,
    DishScanPipeline,
    DishScanWorker,
    KiriWebhookService,
  ],
  exports: [DishScansService, DishScanCleanup],
})
export class DishScansModule {}
