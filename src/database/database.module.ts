import { Module } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { appConfig } from '../config/app.config.js';
import { databaseConfig } from '../config/database.config.js';
import { DB_CONNECTION_RETRY } from '../utils/constants.js';
import { buildPostgresOptions } from './database-options.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [databaseConfig.KEY, appConfig.KEY],
      useFactory: (
        config: ConfigType<typeof databaseConfig>,
        app: ConfigType<typeof appConfig>,
      ) => ({
        ...buildPostgresOptions({ config, isProduction: app.isProduction }),
        // Entities registered with TypeOrmModule.forFeature in each module.
        autoLoadEntities: true,
        retryAttempts: DB_CONNECTION_RETRY.ATTEMPTS,
        retryDelay: DB_CONNECTION_RETRY.DELAY_MS,
      }),
    }),
  ],
})
export class DatabaseModule {}
