import { registerAs } from '@nestjs/config';
import { DB_POOL } from '../utils/constants.js';

// Also called directly (outside Nest) by the TypeORM CLI data source.
export const databaseConfig = registerAs('database', () => ({
  host: process.env.POSTGRES_HOST ?? 'localhost',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  username: process.env.POSTGRES_USER ?? '',
  password: process.env.POSTGRES_PASSWORD ?? '',
  database: process.env.POSTGRES_DB ?? '',
  isSslEnabled: process.env.POSTGRES_SSL === 'true',
  poolMax: Number(process.env.DB_POOL_MAX ?? DB_POOL.DEFAULT_MAX),
}));

export type DatabaseConfig = ReturnType<typeof databaseConfig>;
