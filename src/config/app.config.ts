import { registerAs } from '@nestjs/config';
import { DEFAULT_PORT, PRODUCTION_ENV_NAMES } from '../utils/constants.js';

const isProductionName = (value: string | undefined): boolean =>
  typeof value === 'string' &&
  PRODUCTION_ENV_NAMES.includes(value.trim().toLowerCase());

const parseList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export const appConfig = registerAs('app', () => {
  const isProduction = isProductionName(process.env.NODE_ENV);
  return {
    port: Number(process.env.PORT ?? DEFAULT_PORT),
    isProduction,
    // GraphiQL and introspection: on outside production unless disabled, and
    // never in production (exposes the whole schema).
    isGraphqlPlaygroundEnabled:
      !isProduction && process.env.GRAPHQL_PLAYGROUND !== 'false',
    // Browser origins allowed to call the API with cookies (the web apps).
    corsOrigins: parseList(process.env.CORS_ORIGINS),
    // Domain of the auth cookies; unset = host-only cookie of the API host.
    cookieDomain: process.env.COOKIE_DOMAIN?.trim() || undefined,
    // Reverse proxies in front of the API: `req.ip` (rate limits, sessions)
    // must be the client, not the proxy. Unset = no proxy trusted.
    trustProxyHops:
      process.env.TRUST_PROXY_HOPS === undefined
        ? undefined
        : Number(process.env.TRUST_PROXY_HOPS),
    // Shared with the admin and console servers: their calls carry it in
    // X-FV-Internal, and only then is their X-Forwarded-For (the end user) trusted.
    internalSecret: process.env.FLAVORVIEW_INTERNAL_SECRET?.trim() || undefined,
  };
});

export type AppConfig = ReturnType<typeof appConfig>;
