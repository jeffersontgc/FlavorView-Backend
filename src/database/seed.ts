import { Logger } from '@nestjs/common';
import { rootUserConfig } from '../config/root-user.config.js';
import dataSource from './data-source.js';
import { seedRoles } from './seeds/roles.js';
import { seedRootUser } from './seeds/root-user.js';

const logger = new Logger('Seeder');

/**
 * Base data every environment needs (`yarn seed:run`). Runs after the
 * migrations, in one transaction: either every seeder applies or none does.
 * Each seeder must be idempotent.
 */
const runSeeders = async (): Promise<void> => {
  await dataSource.initialize();
  try {
    await dataSource.transaction(async (manager) => {
      await seedRoles(manager);
      await seedRootUser(manager, rootUserConfig());
    });
    logger.log('Seeders finished');
  } finally {
    await dataSource.destroy();
  }
};

try {
  await runSeeders();
} catch (error) {
  logger.error('Seeders failed', error instanceof Error ? error.stack : error);
  process.exit(1);
}
