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
  OBSERVE_APP_KEY: Joi.string().optional(),
  OBSERVE_APP_SECRET: Joi.string().optional(),
});
