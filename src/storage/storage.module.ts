import { Module } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { FileStorage } from './file-storage.js';
import { LocalDiskStorage } from './local-disk.storage.js';
import { S3Storage } from './s3.storage.js';
import { storageConfig } from './storage.config.js';

@Module({
  providers: [
    {
      provide: FileStorage,
      inject: [storageConfig.KEY],
      useFactory: (config: ConfigType<typeof storageConfig>): FileStorage =>
        config.driver === 's3'
          ? new S3Storage(config.s3)
          : new LocalDiskStorage(config.localDir, config.localPublicBaseUrl),
    },
  ],
  exports: [FileStorage],
})
export class StorageModule {}
