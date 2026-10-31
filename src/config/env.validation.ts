import Joi from 'joi';
import { parseDurationMs } from '../utils/date.js';
import {
  DEFAULT_ACCESS_TOKEN_EXPIRATION,
  DEFAULT_REFRESH_TOKEN_EXPIRATION,
} from './jwt.config.js';

// HS256 secrets: at least 256 bits of text (`openssl rand -base64 48`).
const JWT_SECRET_MIN_LENGTH = 32;

const jwtSecret = Joi.string().min(JWT_SECRET_MIN_LENGTH).required();

const duration = Joi.string().custom((value: string, helpers) =>
  parseDurationMs(value) === null ? helpers.error('any.invalid') : value,
);

// Bucket credentials: required only by the S3 driver (checked by the schema's
// custom rule below, which also keeps Joi's conditional syntax out of the way).
const S3_REQUIRED_VARS = [
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_PUBLIC_BASE_URL',
] as const;

const optionalText = Joi.string().optional().allow('');

// The webhook secret travels in the URL path: URL-safe and long enough not to
// be guessed (`openssl rand -hex 32`).
const KIRI_WEBHOOK_SECRET_MIN_LENGTH = 32;
const URL_SAFE_TOKEN = /^[A-Za-z0-9_-]+$/;

const INTERNAL_SECRET_MIN_LENGTH = 32;

type Env = Record<string, string | undefined>;

// Cross-variable rules: each returns the error message, or null when valid.
const crossVariableRules: ReadonlyArray<(env: Env) => string | null> = [
  (env) => {
    if (env.STORAGE_DRIVER !== 's3') return null;
    const missing = S3_REQUIRED_VARS.filter((name) => !env[name]);
    return missing.length === 0
      ? null
      : `STORAGE_DRIVER=s3 requires ${missing.join(', ')}`;
  },
  (env) =>
    env.PHOTOGRAMMETRY_PROVIDER === 'kiri' && !env.KIRI_API_KEY
      ? 'PHOTOGRAMMETRY_PROVIDER=kiri requires KIRI_API_KEY'
      : null,
  (env) =>
    env.NODE_ENV === 'production' && !env.FLAVORVIEW_INTERNAL_SECRET
      ? 'NODE_ENV=production requires FLAVORVIEW_INTERNAL_SECRET'
      : null,
  (env) =>
    env.PUBLIC_API_URL && !env.KIRI_WEBHOOK_SECRET
      ? 'PUBLIC_API_URL (KIRI webhook) requires KIRI_WEBHOOK_SECRET'
      : null,
];

// Fails the boot when a required variable is missing or malformed.
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'staging', 'production')
    .default('development'),
  PORT: Joi.number().port().optional(),
  GRAPHQL_PLAYGROUND: Joi.string().valid('true', 'false').optional(),
  POSTGRES_HOST: Joi.string().required(),
  POSTGRES_PORT: Joi.number().port().required(),
  POSTGRES_USER: Joi.string().required(),
  POSTGRES_PASSWORD: Joi.string().required(),
  POSTGRES_DB: Joi.string().required(),
  POSTGRES_SSL: Joi.string().valid('true', 'false').optional(),
  DB_POOL_MAX: Joi.number().integer().min(1).optional(),
  ACCESS_TOKEN_SECRET: jwtSecret,
  // A different secret: a refresh token must never pass as an access token.
  REFRESH_TOKEN_SECRET: jwtSecret.invalid(Joi.ref('ACCESS_TOKEN_SECRET')),
  ACCESS_TOKEN_EXPIRATION: duration.default(DEFAULT_ACCESS_TOKEN_EXPIRATION),
  REFRESH_TOKEN_EXPIRATION: duration.default(DEFAULT_REFRESH_TOKEN_EXPIRATION),
  CORS_ORIGINS: Joi.string().optional().allow(''),
  COOKIE_DOMAIN: Joi.string().optional().allow(''),
  TRUST_PROXY_HOPS: Joi.number().integer().min(0).optional(),
  // Shared with the admin and console servers (`openssl rand -hex 32`).
  FLAVORVIEW_INTERNAL_SECRET: Joi.string()
    .min(INTERNAL_SECRET_MIN_LENGTH)
    // The default messages would print the secret.
    .messages({
      'string.min': `"FLAVORVIEW_INTERNAL_SECRET" must be at least ${INTERNAL_SECRET_MIN_LENGTH} characters`,
    })
    .optional()
    .allow(''),
  STORAGE_DRIVER: Joi.string().valid('local', 's3').default('local'),
  STORAGE_LOCAL_DIR: Joi.string().optional().allow(''),
  STORAGE_LOCAL_PUBLIC_URL: Joi.string().optional().allow(''),
  S3_ENDPOINT: Joi.string().uri().optional().allow(''),
  S3_REGION: Joi.string().optional().allow(''),
  S3_BUCKET: optionalText,
  S3_ACCESS_KEY_ID: optionalText,
  S3_SECRET_ACCESS_KEY: optionalText,
  S3_PUBLIC_BASE_URL: Joi.string().uri().optional().allow(''),
  PHOTOGRAMMETRY_PROVIDER: Joi.string().valid('kiri', 'fake').default('kiri'),
  KIRI_API_KEY: optionalText,
  PUBLIC_API_URL: Joi.string().uri().optional().allow(''),
  KIRI_WEBHOOK_SECRET: Joi.string()
    .min(KIRI_WEBHOOK_SECRET_MIN_LENGTH)
    .pattern(URL_SAFE_TOKEN)
    // The default message would print the secret.
    .messages({
      'string.pattern.base': '"KIRI_WEBHOOK_SECRET" must be URL-safe',
    })
    .optional()
    .allow(''),
  FAKE_PROVIDER_FAIL: Joi.string().valid('0', '1').optional(),
  FAKE_PROVIDER_DOWNLOAD_FAILURES: Joi.number().integer().min(0).optional(),
  FAKE_PROVIDER_MODEL_PATH: optionalText,
  SCAN_WORKER_ENABLED: Joi.string().valid('true', 'false').optional(),
  // Python with usd-core for the USDZ converter (default py / python3).
  USD_PYTHON_BIN: optionalText,
  OBSERVE_APP_KEY: Joi.string().optional(),
  OBSERVE_APP_SECRET: Joi.string().optional(),
}).custom((env: Env, helpers) => {
  const violation = crossVariableRules
    .map((rule) => rule(env))
    .find((message) => message !== null);
  return violation
    ? helpers.error('any.custom', { error: new Error(violation) })
    : env;
});
