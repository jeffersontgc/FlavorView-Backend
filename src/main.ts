import { Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureApp } from './common/http/configure-app.js';
import { appConfig } from './config/app.config.js';

const logger = new Logger('Bootstrap');

// Safety net for async work outside a request (Nest only catches route errors).
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection', reason instanceof Error ? reason.stack : reason);
});
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', error.stack);
});

const bootstrap = async (): Promise<void> => {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  const config = app.get<ConfigType<typeof appConfig>>(appConfig.KEY);
  configureApp(app, config);

  await app.listen(config.port);
  logger.log(`GraphQL ready at http://localhost:${config.port}/graphql`);
};

// A failed boot must kill the process instead of being swallowed by the
// unhandledRejection handler above.
try {
  await bootstrap();
} catch (error) {
  logger.error('Bootstrap failed', error instanceof Error ? error.stack : error);
  process.exit(1);
}
