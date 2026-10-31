import { Module } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { FakePhotogrammetryProvider } from './fake/fake-photogrammetry.provider.js';
import { KiriPhotogrammetryProvider } from './kiri/kiri-photogrammetry.provider.js';
import { PhotogrammetryProvider } from './photogrammetry-provider.js';
import { photogrammetryConfig } from './photogrammetry.config.js';

@Module({
  providers: [
    {
      provide: PhotogrammetryProvider,
      inject: [photogrammetryConfig.KEY],
      useFactory: (
        config: ConfigType<typeof photogrammetryConfig>,
      ): PhotogrammetryProvider =>
        config.provider === 'fake'
          ? new FakePhotogrammetryProvider(config.fake)
          : new KiriPhotogrammetryProvider(config.kiriApiKey),
    },
  ],
  exports: [PhotogrammetryProvider],
})
export class PhotogrammetryModule {}
