import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { appConfig } from '../config/app.config.js';
import { databaseConfig } from '../config/database.config.js';
import { buildPostgresOptions } from './database-options.js';

/**
 * Data source of the TypeORM CLI (`yarn migration:*`). It loads the compiled
 * files next to it in dist/, so the commands build first: the project is ESM
 * and has no ts-node.
 */
export default new DataSource({
  ...buildPostgresOptions({
    config: databaseConfig(),
    isProduction: appConfig().isProduction,
  }),
  entities: [join(import.meta.dirname, '../**/*.entity.js')],
  migrations: [join(import.meta.dirname, 'migrations/*.js')],
});
