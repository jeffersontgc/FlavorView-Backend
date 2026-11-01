import { registerAs } from '@nestjs/config';

export const DEFAULT_STORAGE_LOCAL_DIR = './storage';
export const LOCAL_FILES_URL_PREFIX = '/files';

export type StorageDriver = 'local' | 's3';

const trimTrailingSlashes = (value: string): string =>
  value.replace(/\/+$/, '');

// Formats already validated at boot (env.validation.ts).
export const storageConfig = registerAs('storage', () => ({
  driver: (process.env.STORAGE_DRIVER ?? 'local') as StorageDriver,
  localDir: process.env.STORAGE_LOCAL_DIR?.trim() || DEFAULT_STORAGE_LOCAL_DIR,
  // Local files are served by this API under /files; a full URL here (the API
  // origin + /files) makes the returned URLs absolute.
  localPublicBaseUrl: trimTrailingSlashes(
    process.env.STORAGE_LOCAL_PUBLIC_URL?.trim() || LOCAL_FILES_URL_PREFIX,
  ),
  s3: {
    endpoint: process.env.S3_ENDPOINT?.trim() || undefined,
    region: process.env.S3_REGION?.trim() || 'auto',
    // Public bucket (models) and private bucket (scan photos).
    bucket: process.env.S3_BUCKET?.trim() ?? '',
    privateBucket: process.env.S3_PRIVATE_BUCKET?.trim() ?? '',
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
    publicBaseUrl: trimTrailingSlashes(process.env.S3_PUBLIC_BASE_URL ?? ''),
  },
}));

export type StorageConfig = ReturnType<typeof storageConfig>;
