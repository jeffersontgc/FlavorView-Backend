import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigType } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import { JwtModule } from '@nestjs/jwt';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerModule } from '@nestjs/throttler';
import { AnalyticsEventsModule } from './analytics_events/analytics_events.module.js';
import { AppController } from './app.controller.js';
import { AppResolver } from './app.resolver.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { GlobalThrottlerGuard } from './common/guards/global-throttler.guard.js';
import { buildGraphQLModuleOptions } from './common/graphql/graphql-module-options.js';
import { appConfig } from './config/app.config.js';
import { databaseConfig } from './config/database.config.js';
import { envValidationSchema } from './config/env.validation.js';
import { jwtConfig } from './config/jwt.config.js';
import { modelProcessingConfig } from './model-processing/model-processing.config.js';
import { photogrammetryConfig } from './photogrammetry/photogrammetry.config.js';
import { storageConfig } from './storage/storage.config.js';
import { DishScansModule } from './dish-scans/dish-scans.module.js';
import { ConsoleModule } from './console/console.module.js';
import { DatabaseModule } from './database/database.module.js';
import { DishesModule } from './dishes/dishes.module.js';
import { HealthModule } from './health/health.module.js';
import { MenuModule } from './menu/menu.module.js';
import { MenuStatsModule } from './menu-stats/menu-stats.module.js';
import { RestaurantsModule } from './restaurants/restaurants.module.js';
import { RolesModule } from './roles/roles.module.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { UsersModule } from './users/users.module.js';
import { THROTTLE_LIMITS } from './utils/constants.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'web-be',
    }),
    ConfigModule.forRoot({
      isGlobal: true,
      load: [
        appConfig,
        databaseConfig,
        jwtConfig,
        storageConfig,
        photogrammetryConfig,
        modelProcessingConfig,
      ],
      validationSchema: envValidationSchema,
    }),
    // In-memory counters: enough for one instance; several replicas need a
    // shared storage (Redis) so the limits are not multiplied per replica.
    ThrottlerModule.forRoot({ throttlers: [THROTTLE_LIMITS.GLOBAL] }),
    // GlobalThrottlerGuard checks access tokens (no default secret: it names its own).
    JwtModule.register({}),
    // @Interval handlers (the dish scan worker).
    ScheduleModule.forRoot(),
    // In-process events: the public menu reports diner actions without waiting for their storage.
    EventEmitterModule.forRoot(),
    DatabaseModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [appConfig.KEY],
      useFactory: (config: ConfigType<typeof appConfig>) =>
        buildGraphQLModuleOptions({
          isProduction: config.isProduction,
          isPlaygroundEnabled: config.isGraphqlPlaygroundEnabled,
        }),
    }),
    RolesModule,
    RestaurantsModule,
    UsersModule,
    AuthModule,
    CategoriesModule,
    DishesModule,
    DishScansModule,
    AnalyticsEventsModule,
    MenuModule,
    ConsoleModule,
    MenuStatsModule,
    HealthModule,
    UploadsModule,
  ],
  controllers: [AppController],
  providers: [
    // Registered here, before AuthModule's guards: floods are refused before
    // any authentication work.
    { provide: APP_GUARD, useClass: GlobalThrottlerGuard },
    AppService,
    AppResolver,
  ],
})
export class AppModule {}
