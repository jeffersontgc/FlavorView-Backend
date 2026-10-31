import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { AppConfig } from '../../config/app.config.js';
import { serveLocalFiles } from '../../storage/serve-local-files.js';
import { createClientIpResolver } from './client-info.js';

/**
 * HTTP edge of the app, shared by main.ts and the e2e tests so they run the
 * exact production configuration.
 */
export const configureApp = (app: NestExpressApplication, config: AppConfig): void => {
  if (config.trustProxyHops !== undefined) {
    app.set('trust proxy', config.trustProxyHops);
  }
  // First: every later step (rate limits, sessions) sees the end user's IP.
  app.use(createClientIpResolver(config.internalSecret));
  // Security headers. GraphiQL loads its assets from a CDN, so the CSP is off
  // only while the playground is enabled (never in production).
  app.use(
    helmet({
      contentSecurityPolicy: config.isGraphqlPlaygroundEnabled ? false : undefined,
    }),
  );
  // The auth cookies (access_token, refresh_token).
  app.use(cookieParser());
  // Only the listed web apps may call the API with the user's cookies.
  app.enableCors({ origin: config.corsOrigins, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  serveLocalFiles(app);
  app.enableShutdownHooks();
};
