import { Logger } from '@nestjs/common';
import bcrypt from 'bcrypt';
import type { EntityManager } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import type { RootUserConfig } from '../../config/root-user.config.js';
import { Role } from '../../roles/roles.entity.js';
import { User } from '../../users/users.entity.js';
import { PASSWORD_HASH_ROUNDS } from '../../utils/constants.js';
import { Role as RoleType } from '../../utils/roles.js';

const REQUIRED_ENV_BY_FIELD: Record<keyof RootUserConfig, string> = {
  email: 'ROOT_USER_EMAIL',
  password: 'ROOT_USER_PASSWORD',
  firstName: 'ROOT_USER_FIRST_NAME',
  lastName: 'ROOT_USER_LAST_NAME',
};

const logger = new Logger('RootUserSeeder');

const assertRootUserConfig = (config: RootUserConfig): void => {
  const missingVariables = (
    Object.keys(REQUIRED_ENV_BY_FIELD) as (keyof RootUserConfig)[]
  )
    .filter((field) => !config[field])
    .map((field) => REQUIRED_ENV_BY_FIELD[field]);
  if (missingVariables.length > 0) {
    throw new Error(`Missing ${missingVariables.join(', ')} for the root user seed`);
  }
};

/**
 * Creates the first `root` user (global console, no restaurant). Runs after
 * seedRoles. Idempotent: an existing user with that email is left untouched,
 * so a deploy never resets a password changed from the app.
 */
export const seedRootUser = async (
  manager: EntityManager,
  config: RootUserConfig,
): Promise<void> => {
  assertRootUserConfig(config);
  const userRepository = manager.getRepository(User);

  const existingUser = await userRepository.findOne({
    where: { email: config.email },
  });
  if (existingUser) return;

  const rootRole = await manager
    .getRepository(Role)
    .findOne({ where: { value: RoleType.ROOT } });
  if (!rootRole) {
    throw new Error(`Role "${RoleType.ROOT}" not found: run seedRoles first`);
  }

  await userRepository.save(
    userRepository.create({
      uuid: uuidv4(),
      roleId: rootRole.id,
      restaurantId: null,
      firstName: config.firstName,
      lastName: config.lastName,
      email: config.email,
      passwordHash: await bcrypt.hash(config.password, PASSWORD_HASH_ROUNDS),
    }),
  );
  logger.log(`Created root user ${config.email}`);
};
