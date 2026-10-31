import { extname } from 'node:path';
import type { ConfigType } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { IMMUTABLE_CACHE_CONTROL } from './s3.storage.js';
import { LOCAL_FILES_URL_PREFIX, storageConfig } from './storage.config.js';

const CONTENT_TYPES_BY_EXTENSION: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.usdz': 'model/vnd.usdz+zip',
  '.jpg': 'image/jpeg',
};

// Capture photos belong to the pipeline: never served.
const PRIVATE_PATH_PATTERN = /\/photos(\/|$)/;

/**
 * Serves the local-disk store at /files (models are public by design and keys
 * are content-unique, hence immutable). Does nothing for the S3 driver.
 */
export const serveLocalFiles = (app: NestExpressApplication): void => {
  const config = app.get<ConfigType<typeof storageConfig>>(storageConfig.KEY);
  if (config.driver !== 'local') return;

  app.use(
    LOCAL_FILES_URL_PREFIX,
    (request: Request, response: Response, next: NextFunction) => {
      if (PRIVATE_PATH_PATTERN.test(request.path)) {
        response.status(404).end();
        return;
      }
      next();
    },
  );
  app.useStaticAssets(config.localDir, {
    prefix: `${LOCAL_FILES_URL_PREFIX}/`,
    index: false,
    dotfiles: 'deny',
    setHeaders: (response, filePath) => {
      const contentType =
        CONTENT_TYPES_BY_EXTENSION[extname(filePath).toLowerCase()];
      if (contentType) response.setHeader('Content-Type', contentType);
      response.setHeader('Cache-Control', IMMUTABLE_CACHE_CONTROL);
      // The web apps load models from another origin (helmet defaults to same-origin).
      response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      response.setHeader('Access-Control-Allow-Origin', '*');
    },
  });
};
