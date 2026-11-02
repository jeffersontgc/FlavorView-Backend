import { registerAs } from '@nestjs/config';
import { parseDurationMs } from '../utils/date.js';

export const DEFAULT_ACCESS_TOKEN_EXPIRATION = '15m';
export const DEFAULT_REFRESH_TOKEN_EXPIRATION = '7d';

// Formats already validated at boot (env.validation.ts).
export const jwtConfig = registerAs('jwt', () => ({
  accessSecret: process.env.ACCESS_TOKEN_SECRET ?? '',
  refreshSecret: process.env.REFRESH_TOKEN_SECRET ?? '',
  menuPreviewSecret: process.env.MENU_PREVIEW_TOKEN_SECRET ?? '',
  accessTtlMs:
    parseDurationMs(process.env.ACCESS_TOKEN_EXPIRATION) ??
    (parseDurationMs(DEFAULT_ACCESS_TOKEN_EXPIRATION) as number),
  refreshTtlMs:
    parseDurationMs(process.env.REFRESH_TOKEN_EXPIRATION) ??
    (parseDurationMs(DEFAULT_REFRESH_TOKEN_EXPIRATION) as number),
}));

export type JwtConfig = ReturnType<typeof jwtConfig>;
