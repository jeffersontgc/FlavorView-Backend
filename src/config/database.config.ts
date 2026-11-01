import { registerAs } from '@nestjs/config';
import { DB_POOL } from '../utils/constants.js';

const TRUE_FLAG = 'true';

// Also called directly (outside Nest) by the TypeORM CLI data source and the
// seeders. DATABASE_URL (a hosted database, e.g. Supabase's session pooler)
// wins over the POSTGRES_* fields, which stay the local development setup.
export const databaseConfig = registerAs('database', () => ({
  url: process.env.DATABASE_URL?.trim() || undefined,
  host: process.env.POSTGRES_HOST ?? 'localhost',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  username: process.env.POSTGRES_USER ?? '',
  password: process.env.POSTGRES_PASSWORD ?? '',
  database: process.env.POSTGRES_DB ?? '',
  // DB_SSL is the deployment name; POSTGRES_SSL is kept for existing .env files.
  isSslEnabled:
    process.env.DB_SSL === TRUE_FLAG || process.env.POSTGRES_SSL === TRUE_FLAG,
  poolMax: Number(process.env.DB_POOL_MAX ?? DB_POOL.DEFAULT_MAX),
}));

export type DatabaseConfig = ReturnType<typeof databaseConfig>;
