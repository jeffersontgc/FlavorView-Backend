import type { PostgresDataSourceOptions } from 'typeorm/driver/postgres/PostgresDataSourceOptions.js';
import type { DatabaseConfig } from '../config/database.config.js';
import {
  DB_POOL,
  DB_SLOW_QUERY_THRESHOLD_MS,
  MIGRATIONS_TABLE_NAME,
} from '../utils/constants.js';

type ConnectionTarget = Pick<
  PostgresDataSourceOptions,
  'url' | 'host' | 'port' | 'username' | 'password' | 'database'
>;

// A connection string carries every field: the POSTGRES_* ones are not mixed in.
const buildConnectionTarget = (config: DatabaseConfig): ConnectionTarget =>
  config.url
    ? { url: config.url }
    : {
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        database: config.database,
      };

export interface PostgresOptionsInput {
  config: DatabaseConfig;
  isProduction: boolean;
}

/**
 * Connection options shared by the Nest module and the TypeORM CLI, so the app
 * and the migrations always talk to the same database the same way. Entities
 * and migration paths are added by each caller.
 */
export const buildPostgresOptions = ({
  config,
  isProduction,
}: PostgresOptionsInput): PostgresDataSourceOptions => ({
  type: 'postgres',
  ...buildConnectionTarget(config),
  // Hosted servers (Supabase) present a certificate of their own CA, not in
  // Node's store: the link is encrypted, the chain is not verified.
  ...(config.isSslEnabled && { ssl: { rejectUnauthorized: false } }),
  // The schema only changes through migrations, never on boot.
  synchronize: false,
  migrationsRun: false,
  migrationsTableName: MIGRATIONS_TABLE_NAME,
  // Outside production every query is logged so N+1 patterns show up early.
  logging: isProduction ? ['error', 'warn'] : ['query', 'error', 'warn'],
  maxQueryExecutionTime: DB_SLOW_QUERY_THRESHOLD_MS,
  // An `undefined` in a `where` would otherwise be dropped silently and widen
  // the filter (e.g. match every row of another user).
  invalidWhereValuesBehavior: { undefined: 'throw' },
  // pg-pool and session settings.
  extra: {
    max: config.poolMax,
    connectionTimeoutMillis: DB_POOL.CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: DB_POOL.IDLE_TIMEOUT_MS,
    statement_timeout: DB_POOL.STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout: DB_POOL.IDLE_IN_TRANSACTION_TIMEOUT_MS,
    application_name: DB_POOL.APPLICATION_NAME,
  },
});
